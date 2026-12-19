import {
  type AnalysisEvent,
  type AnalysisInput,
  analysisFrameSchema,
  analysisInputSchema,
} from "@morph/contracts";

export type Analyze = (
  input: AnalysisInput,
  signal: AbortSignal,
  progress: (event: AnalysisEvent) => void,
  recheck: () => Promise<void>,
) => Promise<AnalysisEvent>;

// Only the supervisor supplies loopback credentials. Neither headers nor raw errors cross IPC.
export function analysisClient(port: number, token: string): Analyze {
  return async (input, signal, progress, recheck) => {
    const post = (suffix: string, body: unknown) =>
      fetch(`http://127.0.0.1:${port}/v1/analysis${suffix}`, {
        method: "POST",
        redirect: "error",
        signal,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const response = await post("", analysisInputSchema.parse(input));
    if (
      !response.ok ||
      !response.body ||
      !response.headers.get("content-type")?.startsWith("text/event-stream")
    )
      throw new Error("Analysis unavailable");
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let buffer = "",
      stage = "queued",
      repair = false;
    for await (const bytes of response.body) {
      buffer += decoder.decode(bytes, { stream: true });
      if (buffer.length > 2_000_000) throw new Error("Oversized analysis");
      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";
      for (const event of events) {
        if (!event.startsWith("data: ")) throw new Error("Invalid analysis frame");
        const frame = analysisFrameSchema.parse(JSON.parse(event.slice(6)));
        if (frame.generationId !== input.generationId || frame.requestId !== input.pack.requestId)
          throw new Error("Wrong operation");
        if ("check" in frame) {
          if (stage !== "validating" || repair) throw new Error("Unexpected repair");
          repair = true;
          await recheck();
          if (!(await post("/repair", frame)).ok) throw new Error("Repair refused");
          stage = "repair";
          continue;
        }
        if ("error" in frame) return frame;
        if (frame.state === "completed") {
          if (stage !== "validating") throw new Error("Unexpected completion");
          return frame;
        }
        if (
          !(
            (frame.state === "analyzing" && (stage === "queued" || stage === "repair")) ||
            (frame.state === "validating" &&
              (stage === "analyzing" || (stage === "queued" && frame.metrics?.cache === "hit")))
          )
        )
          throw new Error("Out of sequence");
        stage = frame.state;
        progress(frame);
      }
    }
    throw new Error("Incomplete analysis stream");
  };
}
