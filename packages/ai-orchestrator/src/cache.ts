import type { AnalysisModel, CollectionSummary, ContextPack, IntentDraft } from "@morph/contracts";
import { digest } from "./projection.js";
import { promptVersion } from "./prompt.js";

// Cache only bounded, validated selections. Rebind to the checked pack on every hit.
export class PlanCache {
  readonly #items = new Map<string, IntentDraft>();
  key(model: AnalysisModel, pack: ContextPack, collections: readonly CollectionSummary[] = []) {
    return digest([promptVersion, model, pack, collections]);
  }
  get(key: string) {
    return this.#items.get(key);
  }
  set(key: string, draft: IntentDraft) {
    if (this.#items.size >= 16) {
      const oldest = this.#items.keys().next().value;
      if (oldest) this.#items.delete(oldest);
    }
    this.#items.set(key, structuredClone(draft));
  }
}
