// HMAC-SHA256 signed OAuth state helper with expiry and redirect_uri allowlist.
// Prevents OAuth CSRF and cross-user account binding.
import { timingSafeEqualStr } from "./auth-guard.ts";

const ALLOWED_REDIRECT_ORIGINS = new Set([
  "https://app.buildwithmoxiemo.com",
  "https://buildwithmoxiemo.com",
  "https://www.buildwithmoxiemo.com",
  "https://gnvehgdbgcsozaawzgtc.supabase.co",
  "https://mqhipuvkdsvapbhrrzjd.supabase.co",
]);

function getSigningSecret(): string {
  const s = Deno.env.get("OAUTH_STATE_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!s) throw new Error("OAuth state secret not configured");
  return s;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const padded = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacSign(data: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return toBase64Url(new Uint8Array(sig));
}

export function isAllowedRedirectUri(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" && ALLOWED_REDIRECT_ORIGINS.has(parsed.origin)) {
      return true;
    }
    if (parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function signOAuthState(payload: Record<string, unknown>, ttlMs = 15 * 60_000): Promise<string> {
  const secret = getSigningSecret();
  const body = {
    ...payload,
    nonce: crypto.randomUUID(),
    exp: Date.now() + ttlMs,
  };
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(body)));
  const sig = await hmacSign(encoded, secret);
  return `${encoded}.${sig}`;
}

export async function verifyOAuthState(raw: string): Promise<Record<string, unknown> | null> {
  if (!raw || !raw.includes(".")) return null;
  const dot = raw.lastIndexOf(".");
  const encoded = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!encoded || !sig) return null;

  try {
    const secret = getSigningSecret();
    const expected = await hmacSign(encoded, secret);
    if (!timingSafeEqualStr(sig, expected)) return null;
    const parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(encoded)));
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.exp !== "number" || parsed.exp < Date.now()) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

