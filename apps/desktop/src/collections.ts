import {
  type CollectionSummary,
  type ContextPack,
  type LocalCollection,
  localCollectionsMatch,
  MorphError,
  maxCollections,
  type SnapshotKey,
  sameSnapshot,
} from "@morph/contracts";
import type { LocalContext } from "./context.js";

/**
 * Containers whose members the pack only samples. The model sees counts and sampled ids; the
 * renderer receives every member (at most 100) from the same pinned snapshot (AD-46).
 */
export async function gatherCollections(
  context: Pick<LocalContext, "collection">,
  pack: ContextPack,
  signal: AbortSignal,
) {
  const hosts = new Map<
    string,
    { source: number; host: string; key: SnapshotKey; members: number }
  >();
  for (const { reference } of pack.records) {
    if (reference.unit === "block") continue;
    const index = pack.sources.findIndex((s) => sameSnapshot(s.key, reference));
    const source = pack.sources[index];
    if (!source) continue;
    const id = `${index}/${reference.blockId}`;
    const entry = hosts.get(id) ?? {
      source: index + 1,
      host: reference.blockId,
      key: source.key,
      members: 0,
    };
    entry.members++;
    hosts.set(id, entry);
  }
  const summaries: CollectionSummary[] = [];
  const local: LocalCollection[] = [];
  for (const { source, host, key, members } of hosts.values()) {
    if (summaries.length === maxCollections) break;
    signal.throwIfAborted();
    const result = await context.collection(key, host);
    // Nothing to add when the pack already holds every captured member.
    if (result.records.length <= members) continue;
    const alias = `c${summaries.length + 1}`;
    summaries.push({
      alias,
      source,
      host,
      available: result.records.length,
      ...(result.limited ? { limited: true } : {}),
    });
    local.push({ alias, key, host, records: result.records, limited: result.limited });
  }
  signal.throwIfAborted();
  if (!localCollectionsMatch(pack, summaries, local))
    throw new MorphError({
      code: "analysis.stale",
      source: "desktop",
      retryable: true,
      message: "The captured collections changed. Refresh to continue.",
    });
  return { summaries, local };
}
