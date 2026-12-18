import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { capturePages } from "./capture-pages";

/**
 * Deterministic local website fixtures for Electron E2E tests (VERIFICATION.md: fixtures cover
 * behavior repeatably; they are test data, never runtime product data).
 */
export interface FixtureServer {
  origin: string;
  /** Requests received per path, to prove tab switches do not reload pages. */
  hits: Map<string, number>;
  close(): Promise<void>;
}

const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="#3B6EA8"/></svg>`;

const page = (title: string, body: string, head = "") => `<!doctype html>
<html><head><meta charset="utf-8"><title>${title}</title><link rel="icon" href="/icon.svg">${head}
<style>body{font:15px/1.5 -apple-system,system-ui,sans-serif;margin:40px;color:#222}a{display:block;margin:6px 0}</style>
</head><body><h1>${title}</h1>${body}</body></html>`;

const routes: Record<string, (req: IncomingMessage, res: ServerResponse) => void> = {
  "/icon.svg": (_req, res) => send(res, 200, "image/svg+xml", icon),
  "/a": (_req, res) =>
    send(
      res,
      200,
      "text/html",
      page(
        "Fixture A",
        `<p>First fixture page.</p>
        <a id="to-b" href="/b">Go to B</a>
        <a id="new-tab" href="/c" target="_blank">Open C in a new tab</a>
        <a id="file-link" href="file:///etc/hosts">File link</a>
        <a id="app-link" href="morph-app://ui/">App protocol link</a>
        <a id="download" href="/download">Download</a>
        <input id="field" value="">`,
      ),
    ),
  "/b": (_req, res) =>
    send(res, 200, "text/html", page("Fixture B", `<a id="to-a" href="/a">Back to A</a>`)),
  "/c": (_req, res) => send(res, 200, "text/html", page("Fixture C", "<p>Opened from a link.</p>")),
  "/d": (_req, res) => send(res, 200, "text/html", page("Fixture D", "<p>Fourth page.</p>")),
  "/spa": (_req, res) =>
    send(
      res,
      200,
      "text/html",
      page(
        "Fixture SPA",
        `<button id="route" onclick="history.pushState({}, '', '/spa/route')">Route</button>
         <a id="anchor" href="#section">Anchor</a><div id="section" style="margin-top:2000px">Section</div>`,
      ),
    ),
  "/slow": (_req, res) => {
    setTimeout(() => send(res, 200, "text/html", page("Fixture Slow", "<p>Slow page.</p>")), 2500);
  },
  "/popups": (_req, res) =>
    send(
      res,
      200,
      "text/html",
      page(
        "Fixture Popups",
        `<button id="flood" onclick="for (let i = 0; i < 6; i++) window.open('/c?' + i)">Open six</button>`,
      ),
    ),
  "/download": (_req, res) => {
    res.writeHead(200, {
      "content-type": "application/octet-stream",
      "content-disposition": 'attachment; filename="fixture.bin"',
    });
    res.end("fixture");
  },
};

function send(
  res: ServerResponse,
  status: number,
  type: string,
  body: string,
  headers: Record<string, string> = {},
) {
  res.writeHead(status, {
    ...headers,
    "content-type": `${type}; charset=utf-8`,
    "cache-control": "no-store",
  });
  res.end(body);
}

export async function startFixtureServer(): Promise<FixtureServer> {
  const hits = new Map<string, number>();
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://fixture").pathname;
    hits.set(path, (hits.get(path) ?? 0) + 1);
    const route = routes[path] ?? (path.startsWith("/spa") ? routes["/spa"] : undefined);
    const document = capturePages[path];
    if (route) route(req, res);
    else if (document) send(res, 200, document.type, document.body, document.headers);
    else send(res, 404, "text/html", page("Not found", "<p>No such fixture.</p>"));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    hits,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** A loopback port with nothing listening, for connection-refused failures. */
export async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}
