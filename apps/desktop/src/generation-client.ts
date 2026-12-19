import {
  type GenerationFrame,
  type GenerationInput,
  generationFrameSchema,
  generationInputSchema,
  MorphError,
  sameSnapshot,
  type WorkspaceInput,
  workspaceInputSchema,
} from "@morph/contracts";
import { validateProgram } from "@morph/openui-runtime/validate";
import { matches } from "./analysis.js";

export type Generate<Input = GenerationInput> = (
  input: Input,
  signal: AbortSignal,
  receive: (frame: GenerationFrame) => Promise<void>,
) => Promise<void>;

export function generationClient(port: number, token: string): Generate;
export function generationClient(
  port: number,
  token: string,
  route: "workspace",
): Generate<WorkspaceInput>;
export function generationClient(
  port: number,
  token: string,
  route: "morph" | "workspace" = "morph",
): Generate<GenerationInput | WorkspaceInput> {
  const schema = route === "morph" ? generationInputSchema : workspaceInputSchema;
  return async (input, signal, receive) => {
    const post = (path: string, body: unknown) =>
      fetch(`http://127.0.0.1:${port}/v1/${route}${path}`, {
        method: "POST",
        signal,
        redirect: "error",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const response = await post("", schema.parse(input));
    if (
      !response.ok ||
      !response.body ||
      !response.headers.get("content-type")?.startsWith("text/event-stream")
    )
      throw new Error("Generation unavailable");
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let sequence = 0,
      started = false,
      reviewed = false,
      repaired = false,
      buffer = "";
    let terminal: GenerationFrame | undefined;
    const pack = input.pack;
    const key = pack.sources[0]?.key;
    const scope = { sources: pack.sources.map((s) => s.key), collections: input.collections };
    for await (const bytes of response.body) {
      signal.throwIfAborted();
      buffer += decoder.decode(bytes, { stream: true });
      if (buffer.length > 2_000_000) throw new Error("Oversized frame");
      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";
      for (const event of events) {
        if (terminal || !event.startsWith("data: ")) throw new Error("Unexpected data");
        const frame = generationFrameSchema.parse(JSON.parse(event.slice(6)));
        if (
          !key ||
          !sameSnapshot(key, frame.key) ||
          frame.generationId !== input.generationId ||
          frame.requestId !== pack.requestId ||
          frame.scopeFingerprint !== pack.scopeFingerprint ||
          frame.sequence !== ++sequence ||
          sequence > 72
        )
          throw new Error("Unexpected generation");
        if ("error" in frame) {
          await receive(frame);
          throw new MorphError(frame.error);
        }
        if (frame.state === "analyzing") {
          if (started) throw new Error("Duplicate analysis");
          started = true;
        } else if (!started) throw new Error("Missing analysis");
        if (frame.state === "review" || frame.state === "repair") {
          if (frame.state === "review") {
            if (reviewed || !matches(frame.plan, pack, input.generationId))
              throw new Error("Invalid plan");
            reviewed = true;
          } else {
            if (repaired) throw new Error("Duplicate repair");
            repaired = true;
          }
          await receive(frame);
          const { generationId, requestId, scopeFingerprint, library, state } = frame;
          if (
            !(
              await post("/approve", {
                generationId,
                key,
                requestId,
                scopeFingerprint,
                library,
                sequence,
                state,
              })
            ).ok
          )
            throw new Error("Review expired");
          continue;
        }
        if ("program" in frame) {
          if (
            !reviewed ||
            validateProgram(frame.program, pack.records, true, scope) !== frame.program
          )
            throw new Error("Invalid preview");
          if (frame.state === "completed") {
            terminal = frame;
            continue;
          }
        }
        await receive(frame);
      }
    }
    if (!terminal || buffer || decoder.decode()) throw new Error("Incomplete generation");
    signal.throwIfAborted();
    await receive(terminal);
  };
}
