import type { CaptureService } from "@morph/capture-engine";
import type { ObservationState, ObserveRequest } from "@morph/contracts";

/**
 * Morph and workspaces may need the same page observed. The capture service keeps one observer
 * per tab and supersedes it on a second request, so each owner holds a lease instead. The
 * observer stops when its last owner releases it, or when the page ends it.
 */
export class ObservationLeases {
  readonly #held = new Map<string, { pageInstanceId: number; owners: Set<string> }>();
  constructor(private readonly capture: Pick<CaptureService, "observe" | "observation">) {}
  /** The page or capture service ended the observer: every lease on it is gone. */
  ended(tabId: string) {
    this.#held.delete(tabId);
  }
  holds(owner: string, tabId: string, pageInstanceId: number) {
    const held = this.#held.get(tabId);
    const current = this.capture.observation(tabId);
    return (
      !!held?.owners.has(owner) &&
      held.pageInstanceId === pageInstanceId &&
      !!current?.active &&
      current.pageInstanceId === pageInstanceId
    );
  }
  for(owner: string): Pick<CaptureService, "observe"> {
    return {
      observe: async (input: ObserveRequest): Promise<ObservationState> => {
        const { tabId, pageInstanceId } = input;
        const held = this.#held.get(tabId);
        const current = this.capture.observation(tabId);
        const shared =
          held?.pageInstanceId === pageInstanceId &&
          !!current?.active &&
          current.pageInstanceId === pageInstanceId;
        if (input.enabled) {
          if (shared && current) {
            held.owners.add(owner);
            return current;
          }
          const state = await this.capture.observe(input);
          if (state.active) this.#held.set(tabId, { pageInstanceId, owners: new Set([owner]) });
          return state;
        }
        // Never stop an observer another owner holds on a newer document of this tab.
        if (!held) return this.capture.observe(input);
        if (held.pageInstanceId !== pageInstanceId) return current ?? this.capture.observe(input);
        held.owners.delete(owner);
        if (held.owners.size && shared && current) return current;
        this.#held.delete(tabId);
        return this.capture.observe(input);
      },
    };
  }
}
