import { Socket } from "node:net";
import { afterEach, expect, test, vi } from "vitest";
import { gateway, streamingGateway } from "./gateway.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("an SDK client created before a late stub cannot send either synthetic request", async () => {
  // Independent tripwire even if the global fetch guard regresses.
  const socket = vi.spyOn(Socket.prototype, "connect").mockImplementation(() => {
    throw new Error("Unexpected socket attempt");
  });
  const guarded = vi.spyOn(globalThis, "fetch");
  const analyze = gateway("fixture");
  const generate = streamingGateway("fixture");
  const late = vi.fn();
  vi.stubGlobal("fetch", late);
  const signal = new AbortController().signal;
  const messages = [{ role: "user" as const, content: "synthetic fixture" }];
  await expect(analyze("google/gemini-3.6-flash-free", messages, signal)).rejects.toBeDefined();
  await expect(
    generate("google/gemini-4-hydrogen-free", messages, signal, () => {}),
  ).rejects.toBeDefined();
  expect(guarded).toHaveBeenCalledTimes(2);
  expect(late).not.toHaveBeenCalled();
  expect(socket).not.toHaveBeenCalled();
});

test("default test transport refuses direct TCP and external fetch before DNS", async () => {
  expect(() => new Socket().connect({ host: "offline.invalid", port: 443 })).toThrow(
    "External TCP disabled",
  );
  await expect(fetch("https://offline.invalid/")).rejects.toThrow("External fetch disabled");
});
