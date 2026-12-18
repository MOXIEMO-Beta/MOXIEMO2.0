// Shared SSRF guard for server-side URL fetching in Edge Functions.
// Blocks non-HTTP(S) schemes, localhost/loopback, private RFC1918 ranges,
// link-local / cloud metadata (169.254.x.x), CGNAT, and IPv6 local addresses.
// Also validates every redirect hop manually so 30x redirects cannot pivot
// into internal networks.

const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata.goog",
]);

function isPrivateOrReservedIpv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 0) return true;                          // 0.0.0.0/8
  if (a === 10) return true;                         // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true;                        // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true;           // 169.254.0.0/16 link-local / IMDS
  if (a === 172 && b >= 16 && b <= 31) return true;  // 172.16.0.0/12 private
  if (a === 192 && b === 168) return true;           // 192.168.0.0/16 private
  if (a >= 224) return true;                         // multicast / reserved
  return false;
}

function isPrivateOrReservedIpv6(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (!clean.includes(":")) return false;
  if (clean === "::" || clean === "::1") return true;
  if (clean.startsWith("fc") || clean.startsWith("fd")) return true; // ULA fc00::/7
  if (clean.startsWith("fe8") || clean.startsWith("fe9") || clean.startsWith("fea") || clean.startsWith("feb")) return true; // fe80::/10
  // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
  const v4Match = clean.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Match) return isPrivateOrReservedIpv4(v4Match[1]);
  return false;
}

export function assertSafePublicUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Invalid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Blocked URL protocol");
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Blocked internal hostname");
  }
  if (isPrivateOrReservedIpv4(host) || isPrivateOrReservedIpv6(host)) {
    throw new Error("Blocked private or reserved IP");
  }
  return parsed;
}

export function isSafePublicUrl(raw: string): boolean {
  try {
    assertSafePublicUrl(raw);
    return true;
  } catch {
    return false;
  }
}

export async function safeFetch(
  rawUrl: string,
  init: RequestInit = {},
  options: { timeoutMs?: number; maxRedirects?: number } = {},
): Promise<Response> {
  const maxRedirects = options.maxRedirects ?? 4;
  const timeoutMs = options.timeoutMs ?? 8000;
  let currentUrl = assertSafePublicUrl(rawUrl).toString();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp: Response;
    try {
      resp = await fetch(currentUrl, {
        ...init,
        redirect: "manual",
        signal: init.signal ?? controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get("location");
      if (!loc) return resp;
      const next = new URL(loc, currentUrl).toString();
      currentUrl = assertSafePublicUrl(next).toString();
      continue;
    }

    return resp;
  }

  throw new Error("Too many redirects");
}

