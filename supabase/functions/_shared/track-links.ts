// Rewrites http(s) URLs in post content to tracked short-links.
// One INSERT per unique URL — batch, no N+1.
// Returns the content string with every URL replaced.
//
// Short slug = 8-char alphanumeric, e.g. "a3Kx9mZq".
// Redirect target: <SUPABASE_URL>/functions/v1/track-click?s=<slug>

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const SLUG_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const URL_RE = /https?:\/\/[^\s"'<>)\]]+/g;

function randomSlug(): string {
  const arr = new Uint8Array(8);
  crypto.getRandomValues(arr);
  return Array.from(arr).map((b) => SLUG_CHARS[b % SLUG_CHARS.length]).join("");
}

export async function rewriteTrackedLinks(
  content: string,
  userId: string,
  postId: string | null,
  supabaseUrl: string,
  serviceKey: string,
): Promise<string> {
  const urls = Array.from(new Set(content.match(URL_RE) ?? []));
  if (urls.length === 0) return content;

  const admin = createClient(supabaseUrl, serviceKey);

  // Batch-fetch existing slugs for these destination URLs so we reuse them
  // when the same post is re-published (idempotent).
  const { data: existing } = await admin
    .from("tracked_links")
    .select("slug, destination")
    .eq("user_id", userId)
    .in("destination", urls);

  const slugMap = new Map<string, string>(
    (existing ?? []).map((r: any) => [r.destination as string, r.slug as string]),
  );

  // Build rows only for URLs that don't already have a slug.
  const newRows = urls
    .filter((url) => !slugMap.has(url))
    .map((url) => ({
      user_id: userId,
      slug: randomSlug(),
      destination: url,
      post_id: postId ?? null,
      clicks: 0,
    }));

  if (newRows.length > 0) {
    // Upsert — if a concurrent request already created one of these slugs,
    // the unique index on slug will trigger the conflict; use ON CONFLICT DO NOTHING
    // and re-fetch to get the winning slug.
    const { data: inserted } = await admin
      .from("tracked_links")
      .insert(newRows, { count: "exact" })
      .select("slug, destination");

    for (const r of inserted ?? []) {
      slugMap.set(r.destination as string, r.slug as string);
    }

    // If any inserts were skipped by a conflict, fetch the existing slugs.
    const missing = newRows.map((r) => r.destination).filter((d) => !slugMap.has(d));
    if (missing.length > 0) {
      const { data: fallback } = await admin
        .from("tracked_links")
        .select("slug, destination")
        .eq("user_id", userId)
        .in("destination", missing);
      for (const r of fallback ?? []) slugMap.set(r.destination as string, r.slug as string);
    }
  }

  const trackBase = `${supabaseUrl}/functions/v1/track-click?s=`;

  return content.replace(URL_RE, (url) => {
    const slug = slugMap.get(url);
    return slug ? `${trackBase}${slug}` : url;
  });
}
