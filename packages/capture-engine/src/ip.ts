/** Address class of a network peer, for capture eligibility. */
export type AddressClass = "public" | "private" | "loopback" | "invalid";

const parseIpv4 = (value: string): number[] | null => {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  return octets.every((n) => n >= 0 && n <= 255) ? octets : null;
};

function classifyIpv4(octets: number[]): AddressClass {
  const [a = 0, b = 0, c = 0] = octets;
  if (a === 127) return "loopback";
  if (
    a === 0 || // "this" network
    a === 10 ||
    (a === 100 && b >= 64 && b <= 127) || // shared address space (CGNAT)
    (a === 169 && b === 254) || // link-local
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) || // IETF protocol assignments
    (a === 192 && b === 0 && c === 2) || // documentation
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51 && c === 100) || // documentation
    (a === 203 && b === 0 && c === 113) || // documentation
    a >= 224 // multicast, reserved, broadcast
  )
    return "private";
  return "public";
}

/** Expands an IPv6 address to eight 16-bit groups; an embedded IPv4 tail is supported. */
function parseIpv6(value: string): number[] | null {
  let text = value.toLowerCase();
  const zone = text.indexOf("%");
  if (zone !== -1) text = text.slice(0, zone);
  const lastColon = text.lastIndexOf(":");
  const last = text.slice(lastColon + 1);
  if (last.includes(".")) {
    // An embedded IPv4 tail becomes its two 16-bit groups.
    const v4 = parseIpv4(last);
    if (!v4) return null;
    const [a = 0, b = 0, c = 0, d = 0] = v4;
    text = `${text.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const group = (part: string) =>
    part === ""
      ? []
      : part
          .split(":")
          .map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? Number.parseInt(g, 16) : Number.NaN));
  const head = group(halves[0] ?? "");
  const rest = halves.length === 2 ? group(halves[1] ?? "") : [];
  const known = head.length + rest.length;
  if (halves.length === 1 && known !== 8) return null;
  if (halves.length === 2 && known > 7) return null;
  const groups = [...head, ...new Array<number>(8 - known).fill(0), ...rest];
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff)
    ? groups
    : null;
}

function classifyIpv6(groups: number[]): AddressClass {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;
  const v4 = () => [g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff];
  if (groups.every((g) => g === 0)) return "private"; // unspecified
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 1)
    return "loopback";
  // IPv4-mapped (::ffff:a.b.c.d) and NAT64 (64:ff9b::a.b.c.d) carry an IPv4 peer.
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff)
    return classifyIpv4(v4());
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0)
    return classifyIpv4(v4());
  if ((g0 & 0xfe00) === 0xfc00) return "private"; // unique local
  if ((g0 & 0xffc0) === 0xfe80) return "private"; // link-local
  if ((g0 & 0xff00) === 0xff00) return "private"; // multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return "private"; // documentation
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return "private"; // discard
  if (g0 === 0) return "private"; // other reserved ::/16 space, including IPv4-compatible
  return "public";
}

/** Classifies an IP address literal; IPv6 may be bracketed as in URL hosts. */
export function classifyAddress(value: string): AddressClass {
  const text = value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
  const v4 = parseIpv4(text);
  if (v4) return classifyIpv4(v4);
  if (!text.includes(":")) return "invalid";
  const v6 = parseIpv6(text);
  return v6 ? classifyIpv6(v6) : "invalid";
}

/** True when a URL host is an IP literal rather than a domain name. */
export const isAddressLiteral = (host: string) => classifyAddress(host) !== "invalid";
