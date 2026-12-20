import { readFileSync } from "node:fs";
import {
  type ApiConnectionState,
  type ContextPack,
  type GenerationFrame,
  type GenerationModel,
  generationModelSchema,
  intentDraftSchema,
  libraryVersion,
  mediaRegistry,
  morphErrorPayloadSchema,
} from "@morph/contracts";
import { validateProgram } from "@morph/openui-runtime/validate";
import { z } from "zod";
import type { Generate } from "./generation-client.js";

/*
 * Deterministic replay (P14D amendment). Development builds only, opt-in with MORPH_REPLAY_FILE.
 * It stands in for the Gateway behind the API port, so capture, context assembly, the Morph
 * coordinator, main-side media, validation and the renderer all run for real while the plan and
 * program come from a local script instead of inference. Nothing is sent anywhere. Scripts refer
 * to evidence by passage text ("@e{...}") and to images by caption ("@m{...}"); both are resolved
 * against the live pack, so a script that no longer matches the page fails visibly instead of
 * showing unrelated content. Metrics report zero consumption: a replay is never live inference.
 */
const scriptSchema = z.strictObject({
  /** Provenance of the script, for reviewers. */
  note: z.string().max(1000).optional(),
  /** The model whose output this script reproduces (for metrics only). */
  model: generationModelSchema,
  analysisMs: z.number().int().min(0).max(30_000).default(3500),
  firstChunkMs: z.number().int().min(0).max(60_000).default(6000),
  chunkMs: z.number().int().min(50).max(5000).default(900),
  chunks: z.number().int().min(1).max(40).default(8),
  /** Replays a genuine failure path instead of a result. */
  fail: z.string().max(200).optional(),
  intent: z.unknown(),
  program: z.string().min(1).max(60_000),
});
export type ReplayScript = z.input<typeof scriptSchema>;

const normal = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
/** Replaces @e{passage} and @m{caption} anchors with the live pack's aliases. */
export function resolveAnchors(text: string, pack: ContextPack): string {
  const assets = mediaRegistry(pack.records);
  return text
    .replace(/@e\{([^}]{3,200})\}/g, (_, fragment: string) => {
      const index = pack.records.findIndex((r) => normal(r.text).includes(normal(fragment)));
      if (index < 0) throw new Error(`replay: no captured passage contains "${fragment}"`);
      return `e${index + 1}`;
    })
    .replace(/@m\{([^}]{3,200})\}/g, (_, fragment: string) => {
      const asset = assets.find((a) =>
        normal(`${a.media.caption ?? ""} ${a.media.alt ?? ""}`).includes(normal(fragment)),
      );
      if (!asset) throw new Error(`replay: no registered image matches "${fragment}"`);
      return asset.id;
    });
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

interface Upstream {
  readonly state: ApiConnectionState;
  onChange(listener: (state: ApiConnectionState) => void): () => void;
}
/**
 * The API port seen by the Morph coordinator and the renderer while replaying. State mirrors the
 * real supervisor, with a configured, unpaused health so the normal flow is reachable.
 */
export class ReplayApi {
  constructor(
    private upstream: Upstream,
    private file: string,
  ) {}
  #script(): z.output<typeof scriptSchema> {
    return scriptSchema.parse(JSON.parse(readFileSync(this.file, "utf8")));
  }
  #model(): GenerationModel {
    try {
      return this.#script().model;
    } catch {
      return "google/gemini-4-neon-free";
    }
  }
  get state(): ApiConnectionState {
    const state = this.upstream.state;
    if (state.state !== "ready") return state;
    return {
      state: "ready",
      health: {
        ...state.health,
        generationPaused: false,
        gatewayCredential: "configured",
        models: { ...state.health.models, generation: this.#model() },
      },
    };
  }
  onChange(listener: (state: ApiConnectionState) => void) {
    return this.upstream.onChange(() => listener(this.state));
  }
  generate: Generate = async (input, signal, receive) => {
    const started = Date.now();
    const { pack, generationId } = input;
    const base = {
      generationId,
      key: pack.sources[0]?.key,
      requestId: pack.requestId,
      scopeFingerprint: pack.scopeFingerprint,
      library: libraryVersion,
    } as const;
    let sequence = 0;
    const frame = (extra: Record<string, unknown>) =>
      receive({ ...base, sequence: ++sequence, ...extra } as GenerationFrame);
    const script = this.#script();
    const analysis = this.state.state === "ready" ? this.state.health.models.analysis : null;
    await frame({ state: "analyzing" });
    await wait(script.analysisMs, signal);
    const scope = {
      sources: pack.sources.map((s) => s.key),
      collections: input.collections.map((c) => ({
        alias: c.alias,
        source: c.source,
        available: c.available,
        host: c.host,
      })),
    };
    let intent: z.infer<typeof intentDraftSchema>;
    let program: string;
    try {
      intent = intentDraftSchema.parse(
        JSON.parse(resolveAnchors(JSON.stringify(script.intent), pack)),
      );
      program = validateProgram(resolveAnchors(script.program, pack), pack.records, true, scope);
    } catch (error) {
      await frame({
        state: "failed",
        error: morphErrorPayloadSchema.parse({
          code: "generation.invalid",
          source: "api",
          retryable: true,
          message: error instanceof Error ? error.message.slice(0, 200) : "Replay failed.",
        }),
      });
      return;
    }
    const aliases = [
      ...new Set(
        [...JSON.stringify(intent).matchAll(/"e(\d+)(?:\.\d+)?"/g)].map((m) => Number(m[1])),
      ),
    ];
    const bindings = (aliases.length ? aliases : [1]).flatMap((n) => {
      const record = pack.records[n - 1];
      return record ? [{ alias: `e${n}`, reference: record.reference, field: null }] : [];
    });
    await frame({
      state: "review",
      plan: {
        version: 2,
        promptVersion: "semantic-v4",
        generationId,
        requestId: pack.requestId,
        scopeFingerprint: pack.scopeFingerprint,
        objective: pack.objective,
        sources: pack.sources,
        truncated: pack.truncated,
        limitations: pack.limitations,
        excluded: pack.excluded,
        intent,
        bindings,
      },
    });
    await wait(script.firstChunkMs, signal);
    if (script.fail) {
      await frame({
        state: "failed",
        error: morphErrorPayloadSchema.parse({
          code: "generation.invalid",
          source: "api",
          retryable: true,
          message: script.fail,
        }),
      });
      return;
    }
    // Previews exactly as the API builds them from Gateway deltas: at a closing call or line
    // boundary, validated as a streaming prefix, emitted only when the shown program changes.
    // Token-sized deltas over chunks × chunkMs, like a Gateway stream.
    const delta = 6;
    const pause = Math.max(
      1,
      Math.round((script.chunks * script.chunkMs * delta) / program.length),
    );
    let last = "";
    for (let end = delta; end < program.length; end += delta) {
      const raw = program.slice(0, end);
      const boundary = raw.trimEnd().endsWith(")") ? raw.length : raw.lastIndexOf("\n");
      let preview = "";
      try {
        preview =
          boundary > 0 ? validateProgram(raw.slice(0, boundary), pack.records, false, scope) : "";
      } catch {
        preview = "";
      }
      if (preview && preview !== last) {
        last = preview;
        await frame({ state: "streaming", program: preview });
      }
      await wait(pause, signal);
    }
    await frame({
      state: "completed",
      program,
      metrics: {
        analysis: {
          model: analysis ?? "google/gemini-3.6-flash-free",
          cache: "miss",
          evidence: "verified",
          attempts: 0,
          consumed: 0,
          durationMs: script.analysisMs,
          estimated: null,
          usage: [],
        },
        model: script.model,
        usage: null,
        consumed: 0,
        durationMs: Date.now() - started,
      },
      diagnostics: [],
    });
  };
}
