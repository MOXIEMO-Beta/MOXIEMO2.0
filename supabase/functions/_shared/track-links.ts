// Rewrites http(s) URLs in post content to tracked short-links.
// One INSERT per unique URL — batch, no N+1.
// Returns the content string with every URL replaced.
//
// Short slug = 8-char alphanumeric, e.g. "a3Kx9mZq".
// Redirect target: <SUPABASE_URL>/functions/v1/track-click?s=<slug>

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const SLUG_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const URL_RE = /https?:\/\/[^\s"'<>)\]]+/g;
const TRAILING_PUNCT_RE = /[.,;:!?]+$/;
const SLUG_LEN = 8;

function randomSlug(): string {
  // Rejection sampling removes modulo bias (256 % 55 = 36).
  const limit = Math.floor(256 / SLUG_CHARS.length) * SLUG_CHARS.length;
  let out = "";
  while (out.length < SLUG_LEN) {
    const arr = new Uint8Array(SLUG_LEN * 2);
    crypto.getRandomValues(arr);
    for (const b of arr) {
      if (b < limit) {
        out += SLUG_CHARS[b % SLUG_CHARS.length];
        if (out.length === SLUG_LEN) break;
      }
    }
  }
  return out;
}

function splitUrl(raw: string): { clean: string; suffix: string } {
  const match = raw.match(TRAILING_PUNCT_RE);
  if (!match) return { clean: raw, suffix: "" };
  const suffix = match[0];
  return { clean: raw.slice(0, -suffix.length), suffix };
}

function isAlreadyTracked(url: string, trackBase: string): boolean {
  return url.startsWith(trackBase) || url.includes("/functions/v1/track-click?s=");
}

export async function rewriteTrackedLinks(
  content: string,
  userId: string,
  postId: string | null,
  supabaseUrl: string,
  serviceKey: string,
  brandId?: string | null,
): Promise<string> {
  const trackBase = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/track-click?s=`;
  const rawMatches = content.match(URL_RE) ?? [];
  const urls = Array.from(
    new Set(
      rawMatches
        .map((raw) => splitUrl(raw).clean)
        .filter((u) => u && !isAlreadyTracked(u, trackBase)),
    ),
  );
  if (urls.length === 0) return content;

  const admin = createClient(supabaseUrl, serviceKey);

  // Batch-fetch existing slugs for these destination URLs so we reuse them
  // when the same post is re-published (idempotent).
  let existingQ = admin
    .from("tracked_links")
    .select("slug, destination")
    .in("destination", urls);
  existingQ = brandId ? existingQ.eq("brand_id", brandId) : existingQ.eq("user_id", userId);
  const { data: existing } = await existingQ;

  const slugMap = new Map<string, string>(
    (existing ?? []).map((r: { destination: string; slug: string }) => [r.destination, r.slug]),
  );

  // Build rows only for URLs that don't already have a slug.
  const pendingDestinations = urls.filter((url) => !slugMap.has(url));
  const usedSlugs = new Set<string>(slugMap.values());

  const makeRows = (destinations: string[]) =>
    destinations.map((url) => {
      let slug = randomSlug();
      while (usedSlugs.has(slug)) slug = randomSlug();
      usedSlugs.add(slug);
      return {
        user_id: userId,
        ...(brandId ? { brand_id: brandId } : {}),
        slug,
        destination: url,
        post_id: postId ?? null,
        clicks: 0,
      };
    });

  if (pendingDestinations.length > 0) {
    // True ON CONFLICT DO NOTHING on unique slug so collisions never fail the batch.
    const { data: inserted, error: upsertErr } = await admin
      .from("tracked_links")
      .upsert(makeRows(pendingDestinations), { onConflict: "slug", ignoreDuplicates: true })
      .select("slug, destination");

    if (upsertErr) {
      console.warn("[track-links] upsert warning:", upsertErr.message);
    }

    for (const r of inserted ?? []) {
      slugMap.set(r.destination as string, r.slug as string);
    }

    // Re-fetch any destinations that lost a concurrent slug race.
    const missing = pendingDestinations.filter((d) => !slugMap.has(d));
    if (missing.length > 0) {
      let fallbackQ = admin
        .from("tracked_links")
        .select("slug, destination")
        .in("destination", missing);
      fallbackQ = brandId ? fallbackQ.eq("brand_id", brandId) : fallbackQ.eq("user_id", userId);
      const { data: fallback } = await fallbackQ;
      for (const r of fallback ?? []) {
        slugMap.set(r.destination as string, r.slug as string);
      }

      // If a random slug itself collided across users, retry once with fresh slugs.
      const stillMissing = missing.filter((d) => !slugMap.has(d));
      if (stillMissing.length > 0) {
        const { data: retried } = await admin
          .from("tracked_links")
          .upsert(makeRows(stillMissing), { onConflict: "slug", ignoreDuplicates: true })
          .select("slug, destination");
        for (const r of retried ?? []) {
          slugMap.set(r.destination as string, r.slug as string);
        }
      }
    }
  }

  return content.replace(URL_RE, (raw) => {
    const { clean, suffix } = splitUrl(raw);
    if (isAlreadyTracked(clean, trackBase)) return raw;
    const slug = slugMap.get(clean);
    return slug ? `${trackBase}${slug}${suffix}` : raw;
  });
}
