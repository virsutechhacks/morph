import { Socket } from "node:net";

// Install before test modules and SDK clients. Reject non-loopback TCP even if a
// client retained a different fetch or uses Node's HTTP transport directly.
Socket.prototype.connect = new Proxy(Socket.prototype.connect, {
  apply(connect, socket, args: unknown[]) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    const host =
      typeof options === "object" && options !== null && "host" in options ? options.host : args[1];
    if (host !== "127.0.0.1" && host !== "::1")
      throw new Error("External TCP disabled in deterministic tests");
    return Reflect.apply(connect, socket, args);
  },
});

const localFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
  );
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1")
    return Promise.reject(new Error("External fetch disabled in deterministic tests"));
  return localFetch(input, { ...init, redirect: "error" });
};
