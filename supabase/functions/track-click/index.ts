import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// Public endpoint — no auth required. Increments click count and redirects.
// GET /functions/v1/track-click?s=<slug>
serve(async (req) => {
  const url = new URL(req.url);
  const slug = url.searchParams.get("s")?.trim();

  if (!slug) {
    return new Response("Missing slug", { status: 400 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data, error } = await supabase
    .from("tracked_links")
    .select("destination_url, clicks")
    .eq("slug", slug)
    .maybeSingle();

  if (error || !data) {
    return new Response("Link not found", { status: 404 });
  }

  // Increment clicks — fire-and-forget, do not block redirect.
  supabase
    .from("tracked_links")
    .update({ clicks: (data.clicks ?? 0) + 1 })
    .eq("slug", slug)
    .then(() => null)
    .catch(() => null);

  return new Response(null, {
    status: 302,
    headers: { Location: data.destination_url },
  });
});
