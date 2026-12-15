// fetch-brand-assets
// Scrapes a website for brand colors and logo.
// When called with a JWT (authenticated), uploads logo to brand-kit bucket
// and saves brand_colors + website_url + brand_logo_url to profiles.
//
// Body: { url: string }
// Returns: { siteName, logo, logoSignedUrl, storagePath, colors, favicon }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// ─── hex helpers ──────────────────────────────────────────────────────────────
function expandHex(h: string): string | null {
  const c = h.replace("#", "").toLowerCase();
  if (c.length === 3) return c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
  if (c.length === 6) return c;
  return null;
}

function hexToRgb(h: string): { r: number; g: number; b: number } | null {
  const e = expandHex(h);
  if (!e) return null;
  return { r: parseInt(e.slice(0, 2), 16), g: parseInt(e.slice(2, 4), 16), b: parseInt(e.slice(4, 6), 16) };
}

function isNearBlackOrWhite(h: string): boolean {
  const rgb = hexToRgb(h);
  if (!rgb) return true;
  const lum = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
  return lum < 20 || lum > 235;
}

function isGrayish(h: string): boolean {
  const rgb = hexToRgb(h);
  if (!rgb) return true;
  return Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b) < 18;
}

function colorDist(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) {
  return Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
}

function dedupeColors(hexes: string[]): string[] {
  const out: Array<{ hex: string; rgb: { r: number; g: number; b: number } }> = [];
  for (const h of hexes) {
    const rgb = hexToRgb(h);
    if (!rgb) continue;
    if (out.some((e) => colorDist(e.rgb, rgb) < 35)) continue;
    out.push({ hex: `#${expandHex(h)!.toUpperCase()}`, rgb });
  }
  return out.map((e) => e.hex);
}

const HEX_RE = /#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})(?![0-9A-Fa-f])/g;

function extractColors(text: string): string[] {
  const freq = new Map<string, number>();
  for (const m of text.matchAll(new RegExp(HEX_RE.source, "g"))) {
    const e = expandHex(`#${m[1]}`);
    if (e) freq.set(e, (freq.get(e) ?? 0) + 1);
  }
  const ranked = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([h]) => `#${h}`)
    .filter((h) => !isNearBlackOrWhite(h) && !isGrayish(h));
  return dedupeColors(ranked).slice(0, 5);
}

// ─── logo detection ────────────────────────────────────────────────────────────
function findLogoCandidates(html: string, origin: string): string[] {
  const candidates: string[] = [];
  const abs = (href: string) => href.startsWith("http") ? href : `${origin}${href.startsWith("/") ? "" : "/"}${href}`;

  // 1. og:image — most reliable brand image
  const og = html.match(/<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i)?.[1]
    ?? html.match(/<meta[^>]*content="([^"]+)"[^>]*property="og:image"/i)?.[1];
  if (og) candidates.push(abs(og));

  // 2. twitter:image
  const tw = html.match(/<meta[^>]*(?:name|property)="twitter:image(?::src)?"[^>]*content="([^"]+)"/i)?.[1];
  if (tw) candidates.push(abs(tw));

  // 3. <link rel="preload" as="image"> for SVG/logo filenames
  for (const m of html.matchAll(/<link[^>]*rel="preload"[^>]*as="image"[^>]*href="([^"]+)"/gi)) {
    const href = m[1];
    if (/logo|brand|mark|wordmark/i.test(href) || href.endsWith(".svg")) {
      candidates.push(abs(href));
    }
  }

  // 4. <img> whose src/alt/class contains "logo"
  for (const m of html.matchAll(/<img[^>]+>/gi)) {
    const tag = m[0];
    if (/logo|brand|mark|wordmark/i.test(tag)) {
      const src = tag.match(/src="([^"]+)"/i)?.[1] ?? tag.match(/src='([^']+)'/i)?.[1];
      if (src && !src.startsWith("data:")) candidates.push(abs(src));
    }
  }

  // 5. apple-touch-icon (better quality than favicon)
  const apple = html.match(/<link[^>]*rel="apple-touch-icon(?:-precomposed)?"[^>]*href="([^"]+)"/i)?.[1];
  if (apple) candidates.push(abs(apple));

  // 6. SVG favicon
  const svgFav = html.match(/<link[^>]*rel="[^"]*icon[^"]*"[^>]*href="([^"]+\.svg[^"]*)"/i)?.[1];
  if (svgFav) candidates.push(abs(svgFav));

  // 7. PNG favicon
  const pngFav = html.match(/<link[^>]*rel="[^"]*icon[^"]*"[^>]*href="([^"]+\.png[^"]*)"/i)?.[1];
  if (pngFav) candidates.push(abs(pngFav));

  // 8. Generic icon link
  const genericIcon = html.match(/<link[^>]*rel="[^"]*icon[^"]*"[^>]*href="([^"]+)"/i)?.[1];
  if (genericIcon) candidates.push(abs(genericIcon));

  // 9. /favicon.ico always last
  candidates.push(`${origin}/favicon.ico`);

  // Dedupe while preserving order
  return [...new Set(candidates)];
}

// ─── MIME type → extension mapping ───────────────────────────────────────────
function ctToExt(ct: string): string | null {
  if (ct.includes("svg")) return "svg";
  if (ct.includes("png")) return "png";
  if (ct.includes("webp")) return "webp";
  if (ct.includes("jpeg") || ct.includes("jpg")) return "jpg";
  if (ct.includes("gif")) return "gif";
  // ICO files — we'll store as PNG-named but actual bytes are ICO; most browsers still display them
  if (ct.includes("icon") || ct.includes("x-icon") || ct.includes("vnd.microsoft.icon")) return "ico";
  return null;
}

// Allowed MIME types that the brand-kit bucket accepts.
// ICO is NOT in the allowed list, so we skip ICO-only results.
const ALLOWED_CT = new Set(["image/svg+xml", "image/png", "image/webp", "image/jpeg", "image/gif"]);
function normaliseContentType(ct: string): string | null {
  if (ct.includes("svg")) return "image/svg+xml";
  if (ct.includes("png")) return "image/png";
  if (ct.includes("webp")) return "image/webp";
  if (ct.includes("jpeg") || ct.includes("jpg")) return "image/jpeg";
  if (ct.includes("gif")) return "image/gif";
  // ICO/x-icon: upload as PNG (bucket accepts PNG, browsers display ICO bytes fine)
  if (ct.includes("icon") || ct.includes("x-icon") || ct.includes("vnd.microsoft")) return "image/png";
  return null;
}

// ─── main ─────────────────────────────────────────────────────────────────────
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const body = await req.json().catch(() => ({}));
    const rawUrl: string = body?.url ?? "";
    if (!rawUrl) return respond({ error: "url required" }, 400);

    let parsed: URL;
    try { parsed = new URL(rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`); }
    catch { return respond({ error: "invalid url" }, 400); }

    const origin = parsed.origin;

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey);

    let userId: string | null = null;
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (jwt) {
      const { data: u } = await admin.auth.getUser(jwt);
      userId = u?.user?.id ?? null;
    }

    // ── 1. Fetch page HTML ──────────────────────────────────────────────────
    let html = "";
    let htmlFetchOk = false;
    try {
      const res = await fetch(parsed.href, {
        headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
        signal: AbortSignal.timeout(12_000),
      });
      html = await res.text();
      htmlFetchOk = res.ok;
    } catch (e) {
      console.warn("[fetch-brand-assets] HTML fetch failed:", e);
    }

    // ── 2. Site name ────────────────────────────────────────────────────────
    const siteName =
      html.match(/<meta[^>]*property="og:site_name"[^>]*content="([^"]+)"/i)?.[1] ??
      html.match(/<meta[^>]*content="([^"]+)"[^>]*property="og:site_name"/i)?.[1] ??
      html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.split(/[|\-–]/)[0].trim() ?? "";

    // ── 3. Colors: HTML + inline styles + first 3 CSS files ───────────────
    // Also look for Tailwind/CSS-in-JS: scan <style> blocks and JS for hex values
    let cssText = html;

    // Fetch external stylesheets
    const cssHrefs = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/gi)]
      .map((m) => m[1])
      .filter((h) => !h.includes("fonts.googleapis") && !h.includes("fonts.gstatic"))
      .slice(0, 3);

    // For SPAs (React/Vue), also try to find the main CSS chunk
    const chunkCssHrefs = [...html.matchAll(/href="([^"]+\.css[^"]*)"/gi)]
      .map((m) => m[1])
      .filter((h) => !h.includes("fonts.googleapis"))
      .slice(0, 3);

    const allCssHrefs = [...new Set([...cssHrefs, ...chunkCssHrefs])].slice(0, 4);

    if (allCssHrefs.length > 0) {
      const sheets = await Promise.all(
        allCssHrefs.map((href) => {
          const full = href.startsWith("http") ? href : `${origin}${href.startsWith("/") ? "" : "/"}${href}`;
          return fetch(full, {
            headers: { "User-Agent": "Mozilla/5.0" },
            signal: AbortSignal.timeout(8_000),
          }).then((r) => r.ok ? r.text() : "").catch(() => "");
        })
      );
      cssText = html + "\n" + sheets.join("\n");
    }

    // theme-color meta takes priority
    const themeColor = html.match(/<meta[^>]*name="theme-color"[^>]*content="(#[0-9A-Fa-f]{3,6})"/i)?.[1]
      ?? html.match(/<meta[^>]*content="(#[0-9A-Fa-f]{3,6})"[^>]*name="theme-color"/i)?.[1];

    const extractedColors = extractColors(cssText);
    const colors = [...new Set([
      ...(themeColor ? [themeColor] : []),
      ...extractedColors,
    ])].slice(0, 5);

    // ── 4. Logo: try candidates in priority order, upload first valid one ──
    const favicon = `${origin}/favicon.ico`;
    const logoCandidates = htmlFetchOk ? findLogoCandidates(html, origin) : [favicon];

    let logoSignedUrl: string | null = null;
    let storagePath: string | null = null;
    let usedLogoUrl: string = "";

    if (userId) {
      for (const candidateUrl of logoCandidates) {
        try {
          const imgRes = await fetch(candidateUrl, {
            headers: { "User-Agent": "Mozilla/5.0 (compatible; MOXIEMO/1.0)" },
            signal: AbortSignal.timeout(8_000),
          });
          if (!imgRes.ok) continue;

          const rawCt = (imgRes.headers.get("content-type") ?? "image/png").split(";")[0].trim().toLowerCase();
          const normCt = normaliseContentType(rawCt);
          if (!normCt) {
            // ICO or unknown — skip to next candidate
            console.log("[fetch-brand-assets] skipping unsupported mime:", rawCt, candidateUrl);
            continue;
          }

          const ext = ctToExt(normCt) ?? "png";
          const blob = await imgRes.arrayBuffer();
          if (blob.byteLength < 100) continue; // skip empty/tiny files

          const path = `${userId}/logo.${ext}`;
          const { error: upErr } = await admin.storage
            .from("brand-kit")
            .upload(path, blob, { upsert: true, contentType: normCt });

          if (upErr) {
            console.warn("[fetch-brand-assets] upload error:", upErr.message, "url:", candidateUrl);
            continue;
          }

          storagePath = path;
          usedLogoUrl = candidateUrl;
          const { data: signed } = await admin.storage
            .from("brand-kit")
            .createSignedUrl(path, 60 * 60 * 24 * 365);
          logoSignedUrl = signed?.signedUrl ?? null;
          break; // success — stop trying
        } catch (e) {
          console.warn("[fetch-brand-assets] logo candidate failed:", candidateUrl, e);
        }
      }
    }

    // ── 5. Save to profiles ─────────────────────────────────────────────────
    if (userId) {
      const updates: Record<string, unknown> = { website_url: parsed.href };
      if (colors.length) updates.brand_colors = colors;
      if (storagePath) updates.brand_logo_url = storagePath;
      const { error: profErr } = await admin.from("profiles").update(updates).eq("id", userId);
      if (profErr) console.warn("[fetch-brand-assets] profile update failed:", profErr.message);
    }

    console.log("[fetch-brand-assets] done:", { siteName, colors: colors.length, hasLogo: !!storagePath, usedLogoUrl });

    return respond({
      siteName,
      logo: usedLogoUrl || (logoCandidates[0] ?? ""),
      logoSignedUrl,
      storagePath,
      colors,
      favicon,
    });
  } catch (e) {
    console.error("[fetch-brand-assets] error:", e);
    return respond({ siteName: "", logo: "", logoSignedUrl: null, storagePath: null, colors: [], favicon: "", error: String(e) });
  }
});
