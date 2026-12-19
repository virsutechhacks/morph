// Install before any unit-test module constructs an SDK client. Simulated transports
// may replace fetch in a test. The underlying network remains loopback-only.
const localFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
  );
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1")
    return Promise.reject(new Error("External fetch disabled in deterministic tests"));
  return localFetch(input, { ...init, redirect: "error" });
};
