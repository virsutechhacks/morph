import type { CaptureSignals } from "@morph/contracts";
import { describe, expect, test } from "vitest";
import { documentEligibility, networkEligibility, urlEligibility } from "./eligibility.js";

const strict = { allowLoopback: false };
const fixtures = { allowLoopback: true };
// Assembled at runtime so that no token-like literal is committed.
const token = ["a1B2", "c3D4", "e5F6", "g7H8", "i9J0"].join("");

describe("urlEligibility", () => {
  test("public https pages are eligible", () => {
    expect(urlEligibility("https://en.wikipedia.org/wiki/Web_browser", strict)).toEqual([]);
    expect(urlEligibility("https://news.ycombinator.com/item?id=1#comment", strict)).toEqual([]);
  });

  test("non-web documents are not pages", () => {
    for (const url of [
      "file:///etc/hosts",
      "data:text/html,hi",
      "about:blank",
      "chrome://settings",
      "morph://app/index.html",
      "javascript:alert(1)",
      "not a url",
    ])
      expect(urlEligibility(url, strict)).toEqual(["not-web-page"]);
  });

  test("plain http is insecure unless it is a loopback fixture in development", () => {
    expect(urlEligibility("http://example.com/", strict)).toEqual(["insecure-transport"]);
    expect(urlEligibility("http://127.0.0.1:4100/article", strict)).toEqual([
      "insecure-transport",
      "private-network",
    ]);
    expect(urlEligibility("http://127.0.0.1:4100/article", fixtures)).toEqual([]);
    expect(urlEligibility("http://localhost:4100/", fixtures)).toEqual([]);
    expect(urlEligibility("http://example.com/", fixtures)).toEqual(["insecure-transport"]);
  });

  test("private hosts are denied", () => {
    for (const url of [
      "https://192.168.1.1/",
      "https://10.0.0.8/admin",
      "https://[fd00::1]/",
      "https://printer.local/",
      "https://wiki.corp/",
      "https://router.home.arpa/",
      "https://intranet/",
      "https://169.254.169.254/latest",
    ])
      expect(urlEligibility(url, strict)).toContain("private-network");
    expect(urlEligibility("https://192.168.1.1/", fixtures)).toContain("private-network");
  });

  test("credentials and tokens in the URL are denied", () => {
    expect(urlEligibility("https://user:pw@example.com/", strict)).toEqual(["credentials-in-url"]);
    expect(urlEligibility(`https://example.com/cb?access_token=${token}`, strict)).toEqual([
      "sensitive-url-parameters",
    ]);
    expect(urlEligibility(`https://example.com/cb#access_token=${token}&x=1`, strict)).toEqual([
      "sensitive-url-parameters",
    ]);
    expect(urlEligibility(`https://example.com/login?code=${token}`, strict)).toEqual([
      "sensitive-url-parameters",
    ]);
    expect(urlEligibility("https://example.com/search?code=python", strict)).toEqual([]);
  });
});

describe("networkEligibility", () => {
  const url = "https://example.com/";
  test("the document must come from a verified public peer", () => {
    expect(
      networkEligibility({ address: "public", authorization: false, status: 200 }, url, strict),
    ).toEqual([]);
    expect(networkEligibility(null, url, strict)).toEqual(["unverified-origin"]);
    expect(
      networkEligibility({ address: "unknown", authorization: false, status: 200 }, url, strict),
    ).toEqual(["unverified-origin"]);
    expect(
      networkEligibility({ address: "private", authorization: false, status: 200 }, url, strict),
    ).toEqual(["private-network"]);
  });

  test("a public name served from a loopback peer is private outside fixtures", () => {
    const facts = { address: "loopback" as const, authorization: false, status: 200 };
    expect(networkEligibility(facts, url, fixtures)).toEqual(["private-network"]);
    expect(networkEligibility(facts, "http://127.0.0.1:4100/", fixtures)).toEqual([]);
    expect(networkEligibility(facts, "http://127.0.0.1:4100/", strict)).toEqual([
      "private-network",
    ]);
  });

  test("authenticated requests and challenges are denied", () => {
    expect(
      networkEligibility({ address: "public", authorization: true, status: 200 }, url, strict),
    ).toEqual(["authenticated-request"]);
    expect(
      networkEligibility({ address: "public", authorization: false, status: 401 }, url, strict),
    ).toEqual(["authentication-required"]);
    expect(
      networkEligibility({ address: "public", authorization: false, status: 407 }, url, strict),
    ).toEqual(["authentication-required"]);
  });
});

describe("documentEligibility", () => {
  const clean: CaptureSignals = {
    visiblePasswordFields: 0,
    hiddenPasswordFields: 2,
    paymentFields: 0,
    oneTimeCodeFields: 0,
    signedIn: false,
    noAi: false,
  };
  test("a public document without sensitive signals is eligible", () => {
    expect(documentEligibility(clean, "text/html")).toEqual([]);
    expect(documentEligibility(clean, "application/xhtml+xml")).toEqual([]);
  });
  test("each signal denies capture", () => {
    expect(documentEligibility({ ...clean, visiblePasswordFields: 1 }, "text/html")).toEqual([
      "credential-form",
    ]);
    expect(documentEligibility({ ...clean, oneTimeCodeFields: 1 }, "text/html")).toEqual([
      "credential-form",
    ]);
    expect(documentEligibility({ ...clean, paymentFields: 2 }, "text/html")).toEqual([
      "payment-form",
    ]);
    expect(documentEligibility({ ...clean, signedIn: true }, "text/html")).toEqual(["signed-in"]);
    expect(documentEligibility({ ...clean, noAi: true }, "text/html")).toEqual([
      "site-restriction",
    ]);
    expect(documentEligibility(clean, "application/json")).toEqual(["unsupported-document"]);
  });
});
