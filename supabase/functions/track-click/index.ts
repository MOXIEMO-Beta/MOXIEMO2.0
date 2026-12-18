import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

function safeRedirectUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

// Public endpoint — no auth required. Atomically increments click count and redirects.
// GET /functions/v1/track-click?s=<slug>
Deno.serve(async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405 });
  }

  const url = new URL(req.url);
  const slug = url.searchParams.get("s")?.trim();

  if (!slug || !/^[A-Za-z0-9_-]{4,32}$/.test(slug)) {
    return new Response("Invalid slug", { status: 400 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data, error } = await supabase
    .from("tracked_links")
    .select("destination")
    .eq("slug", slug)
    .maybeSingle();

  if (error || !data) {
    return new Response("Link not found", { status: 404 });
  }

  const destination = safeRedirectUrl(data.destination);
  if (!destination) {
    return new Response("Invalid destination URL", { status: 400 });
  }

  // Only count actual GET navigations (skip HEAD link-preview probes).
  if (req.method === "GET") {
    try {
      await supabase.rpc("increment_link_clicks", { p_slug: slug });
    } catch {
      // Never block redirect if counter update fails.
    }
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: destination,
      "Cache-Control": "no-store",
    },
  });
});
