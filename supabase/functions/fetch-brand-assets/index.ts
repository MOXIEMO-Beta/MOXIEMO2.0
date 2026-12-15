// fetch-brand-assets
// Scrapes a website for brand colors and logo.
// When called with a JWT (authenticated), also uploads the logo to the brand-kit
// storage bucket and saves brand_colors + website_url + brand_logo_url to profiles.
//
// Body: { url: string }
// Returns: { siteName, logo, logoSignedUrl, colors, favicon }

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
  return lum < 28 || lum > 225;
}

function isGrayish(h: string): boolean {
  const rgb = hexToRgb(h);
  if (!rgb) return true;
  return Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b) < 22;
}

function colorDist(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) {
  return Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
}

function dedupeColors(hexes: string[]): string[] {
  const out: Array<{ hex: string; rgb: { r: number; g: number; b: number } }> = [];
  for (const h of hexes) {
    const rgb = hexToRgb(h);
    if (!rgb) continue;
    if (out.some((e) => colorDist(e.rgb, rgb) < 40)) continue;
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
function findLogoUrl(html: string, origin: string): string {
  // 1. og:image — most reliable brand image
  const og = html.match(/<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i)?.[1];
  if (og) return og.startsWith("http") ? og : `${origin}${og}`;

  // 2. <link rel="preload" as="image"> for SVG/logo filenames
  for (const m of html.matchAll(/<link[^>]*rel="preload"[^>]*as="image"[^>]*href="([^"]+)"/gi)) {
    const href = m[1];
    if (/logo|brand|mark|wordmark/i.test(href) || href.endsWith(".svg")) {
      return href.startsWith("http") ? href : `${origin}${href.startsWith("/") ? "" : "/"}${href}`;
    }
  }

  // 3. <img> whose src/alt/class contains "logo"
  const imgM = html.match(/<img[^>]+(?:src|alt|class)="[^"]*logo[^"]*"[^>]*/i);
  if (imgM) {
    const src = imgM[0].match(/src="([^"]+)"/i)?.[1];
    if (src) return src.startsWith("http") ? src : `${origin}${src.startsWith("/") ? "" : "/"}${src}`;
  }

  // 4. favicon
  const fav = html.match(/<link[^>]*rel="[^"]*icon[^"]*"[^>]*href="([^"]+)"/i)?.[1] ?? "/favicon.ico";
  return fav.startsWith("http") ? fav : `${origin}${fav.startsWith("/") ? "" : "/"}${fav}`;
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

    // Resolve caller for authenticated saves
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
    try {
      const res = await fetch(parsed.href, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; MOXIEMO/1.0)" },
        signal: AbortSignal.timeout(10_000),
      });
      html = await res.text();
    } catch {
      return respond({ siteName: "", logo: "", logoSignedUrl: null, colors: [], favicon: "" });
    }

    // ── 2. Site name ────────────────────────────────────────────────────────
    const siteName =
      html.match(/<meta[^>]*property="og:site_name"[^>]*content="([^"]+)"/i)?.[1] ??
      html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.split(/[|\-–]/)[0].trim() ?? "";

    // ── 3. Colors: HTML + first 2 CSS files ────────────────────────────────
    let cssText = html;
    const cssHrefs = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/gi)]
      .map((m) => m[1])
      .filter((h) => !h.includes("fonts.googleapis"))
      .slice(0, 2);

    if (cssHrefs.length > 0) {
      const sheets = await Promise.all(
        cssHrefs.map((href) => {
          const full = href.startsWith("http") ? href : `${origin}${href.startsWith("/") ? "" : "/"}${href}`;
          return fetch(full, { signal: AbortSignal.timeout(6_000) }).then((r) => r.text()).catch(() => "");
        })
      );
      cssText = html + "\n" + sheets.join("\n");
    }

    const themeColor = html.match(/<meta[^>]*name="theme-color"[^>]*content="([^"]+)"/i)?.[1];
    const colors = [...new Set([
      ...(themeColor ? [themeColor] : []),
      ...extractColors(cssText),
    ])].slice(0, 5);

    // ── 4. Logo: find URL from HTML, then fetch server-side and upload ──────
    const logoUrl = findLogoUrl(html, origin);
    const favicon = `${origin}/favicon.ico`;

    let logoSignedUrl: string | null = null;
    let storagePath: string | null = null;

    if (userId && logoUrl) {
      try {
        const imgRes = await fetch(logoUrl, {
          headers: { "User-Agent": "Mozilla/5.0 (compatible; MOXIEMO/1.0)" },
          signal: AbortSignal.timeout(8_000),
        });
        if (imgRes.ok) {
          const blob = await imgRes.arrayBuffer();
          const ct = imgRes.headers.get("content-type") ?? "image/png";
          const ext = ct.includes("svg") ? "svg" : ct.includes("png") ? "png" : ct.includes("webp") ? "webp" : "jpg";
          const path = `${userId}/logo.${ext}`;

          const { error: upErr } = await admin.storage
            .from("brand-kit")
            .upload(path, blob, { upsert: true, contentType: ct });

          if (!upErr) {
            storagePath = path;
            const { data: signed } = await admin.storage
              .from("brand-kit")
              .createSignedUrl(path, 60 * 60 * 24 * 365);
            logoSignedUrl = signed?.signedUrl ?? null;
          }
        }
      } catch (e) {
        console.warn("[fetch-brand-assets] logo upload failed:", e);
        // non-fatal — return colors without logo
      }
    }

    // ── 5. Save everything to profiles in one UPDATE ────────────────────────
    if (userId) {
      const updates: Record<string, unknown> = { website_url: parsed.href };
      if (colors.length) updates.brand_colors = colors;
      if (storagePath) updates.brand_logo_url = storagePath;
      await admin.from("profiles").update(updates).eq("id", userId);
    }

    return respond({
      siteName,
      logo: logoUrl,
      logoSignedUrl,       // ready-to-display signed URL (null if logo save failed)
      storagePath,         // storage path for the uploaded logo
      colors,
      favicon,
    });
  } catch (e) {
    console.error("[fetch-brand-assets] error:", e);
    return respond({ siteName: "", logo: "", logoSignedUrl: null, colors: [], favicon: "", error: String(e) });
  }
});
