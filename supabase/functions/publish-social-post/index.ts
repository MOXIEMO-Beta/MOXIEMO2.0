import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { rewriteTrackedLinks } from "../_shared/track-links.ts";
import { isServiceRoleRequest } from "../_shared/auth-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    let {
      user_id,
      post_id,
      postId,
      connection_id,
      connectionId,
      platform,
      content,
    } = body ?? {};

    post_id = post_id ?? postId;
    connection_id = connection_id ?? connectionId;

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Strict caller authentication:
    // - service_role callers may specify body.user_id.
    // - All other callers MUST present a valid user JWT; body.user_id is ignored.
    const isServiceRole = isServiceRoleRequest(req);
    if (isServiceRole) {
      if (!user_id) {
        return json({ error: "user_id required for service role call" }, 400);
      }
    } else {
      const authHeader = req.headers.get("Authorization") ?? "";
      const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
      if (!jwt) return json({ error: "unauthorized" }, 401);
      const { data: u, error: uErr } = await supabase.auth.getUser(jwt);
      if (uErr || !u?.user?.id) return json({ error: "unauthorized" }, 401);
      user_id = u.user.id;
    }

    if (!post_id && !content) {
      return json({ error: "post_id or inline content required" }, 400);
    }

    // Load the post — check content_items first (primary store), fall back to social_posts.
    // If post_id is absent but content was provided inline, build a minimal post object.
    let post: any = null;
    if (post_id) {
      const { data: ci } = await supabase
        .from("content_items")
        .select("id, user_id, brand_id, platform, body, image_url")
        .eq("id", post_id)
        .eq("user_id", user_id)
        .maybeSingle();
      if (ci) {
        post = {
          id: ci.id,
          user_id: ci.user_id,
          brand_id: ci.brand_id ?? null,
          platforms: [ci.platform ?? "linkedin"],
          content_by_platform: { [ci.platform ?? "linkedin"]: ci.body ?? "" },
          media_urls: ci.image_url ? [ci.image_url] : [],
        };
      } else {
        const { data: sp } = await supabase
          .from("social_posts")
          .select("id, user_id, brand_id, platforms, content_by_platform, media_urls")
          .eq("id", post_id)
          .eq("user_id", user_id)
          .maybeSingle();
        post = sp ?? null;
      }
      if (!post) return json({ error: "post_not_found" }, 404);
    } else {
      post = {
        id: null,
        user_id,
        brand_id: body?.brand_id ?? null,
        platforms: [platform ?? "linkedin"],
        content_by_platform: { [platform ?? "linkedin"]: content },
        media_urls: [],
      };
    }

    if (!platform) {
      const raw = (post.platforms ?? [])[0] ?? "linkedin";
      platform = String(raw).toLowerCase() === "twitter" ? "x" : String(raw).toLowerCase();
    }
    if (!content) {
      const cbp = (post.content_by_platform ?? {}) as Record<string, string>;
      content = cbp[platform] ?? cbp[Object.keys(cbp)[0] ?? ""] ?? "";
    }
    if (!content) return json({ error: "post_has_no_content" }, 400);

    // Rewrite any http(s) URLs in content to tracked short-links.
    try {
      content = await rewriteTrackedLinks(
        content,
        user_id,
        post_id,
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
        post.brand_id ?? null,
      );
    } catch (linkErr) {
      console.warn("[publish-social-post] link rewrite skipped:", linkErr);
    }

    // Instagram, Facebook → Zernio. LinkedIn → direct OAuth path below. X → coming soon.
    const ZERNIO_SUPPORTED = new Set(["instagram", "facebook"]);

    if (ZERNIO_SUPPORTED.has(platform)) {
      let connection: any = null;
      if (connection_id) {
        const { data, error } = await supabase
          .from("social_connections")
          .select("*")
          .eq("id", connection_id)
          .eq("user_id", user_id)
          .maybeSingle();
        if (error || !data) return json({ error: "connection_not_found" }, 404);
        connection = data;
      } else {
        const { data: connections, error: connsErr } = await supabase
          .from("social_connections")
          .select("*")
          .eq("user_id", user_id)
          .eq("platform", platform);
        if (connsErr) return json({ error: connsErr.message }, 500);
        if (!connections || connections.length === 0) {
          const label = platform.charAt(0).toUpperCase() + platform.slice(1);
          return json({ error: `${label} is not connected. Connect it in Settings.` }, 400);
        }
        connection = connections[0];
      }

      return await publishViaZernio({
        supabase,
        user_id,
        post,
        post_id,
        platform,
        content,
        connection,
      });
    }

    if (platform !== "linkedin") {
      return json({ error: `Platform ${platform} requires a Zernio connection. Connect it in Settings.` }, 400);
    }

    // ── Direct LinkedIn path (personal + company pages via direct OAuth) ────────
    let connection: any = null;
    if (connection_id) {
      const { data, error } = await supabase
        .from("social_connections")
        .select("*")
        .eq("id", connection_id)
        .eq("user_id", user_id)
        .maybeSingle();
      if (error || !data) return json({ error: "connection_not_found" }, 404);
      connection = data;
    } else {
      const { data: connections, error: connsErr } = await supabase
        .from("social_connections")
        .select("*")
        .eq("user_id", user_id)
        .eq("platform", platform);
      if (connsErr) return json({ error: connsErr.message }, 500);
      if (!connections || connections.length === 0) {
        return json({ error: "no_connection" }, 400);
      }
      if (connections.length > 1) {
        return json({
          error: "multiple_destinations_available",
          connections: connections.map((c: any) => ({
            id: c.id,
            connection_type: c.connection_type,
            organization_name: c.organization_name,
            profile_name: c.profile_name,
          })),
        }, 409);
      }
      connection = connections[0];
    }

    if (!connection.access_token) {
      return json({ error: "LinkedIn auth missing — reconnect your account" }, 401);
    }

    let authorUrn: string;
    if (connection.connection_type === "company" && connection.organization_id) {
      authorUrn = `urn:li:organization:${connection.organization_id}`;
    } else {
      const profileRes = await fetch("https://api.linkedin.com/v2/userinfo", {
        headers: { Authorization: `Bearer ${connection.access_token}` },
      });
      if (!profileRes.ok) {
        const t = await profileRes.text();
        console.error("LinkedIn userinfo error", profileRes.status, t);
        return json({ error: "LinkedIn auth expired — reconnect your account" }, 401);
      }
      const profile = await profileRes.json();
      authorUrn = `urn:li:person:${profile.sub}`;
    }

    const postRes = await fetch("https://api.linkedin.com/v2/ugcPosts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connection.access_token}`,
        "Content-Type": "application/json",
        "X-Restli-Protocol-Version": "2.0.0",
      },
      body: JSON.stringify({
        author: authorUrn,
        lifecycleState: "PUBLISHED",
        specificContent: {
          "com.linkedin.ugc.ShareContent": {
            shareCommentary: { text: content },
            shareMediaCategory: "NONE",
          },
        },
        visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
      }),
    });

    const result = await postRes.json().catch(() => ({}));
    if (!postRes.ok) {
      console.error("LinkedIn publish error", postRes.status, result);
      return json({ error: result?.message ?? `LinkedIn publish failed (${postRes.status})` }, 500);
    }

    const publishedAt = new Date().toISOString();
    const key = "linkedin";
    if (post_id) {
      const { count: ciUpdated } = await supabase
        .from("content_items")
        .update({ status: "published", published_at: publishedAt })
        .eq("id", post_id)
        .select("id", { count: "exact", head: true });
      if ((ciUpdated ?? 0) === 0) {
        const { error: rpcErr } = await supabase.rpc("merge_platform_post_id", {
          p_post_id: post_id,
          p_key: key,
          p_value: result.id,
          p_status: "published",
          p_published_at: publishedAt,
        });
        if (rpcErr) {
          const { data: existing } = await supabase
            .from("social_posts").select("platform_post_ids").eq("id", post_id).maybeSingle();
          const prevIds = (existing?.platform_post_ids ?? {}) as Record<string, unknown>;
          await supabase.from("social_posts").update({
            status: "published", published_at: publishedAt,
            platform_post_ids: { ...prevIds, [key]: result.id },
          }).eq("id", post_id);
        }
      } else {
        const { data: existing } = await supabase
          .from("social_posts")
          .select("id, platform_post_ids")
          .eq("source_content_item_id", post_id)
          .maybeSingle();
        if (existing) {
          const prevIds = (existing.platform_post_ids ?? {}) as Record<string, unknown>;
          await supabase.from("social_posts").update({
            status: "published",
            published_at: publishedAt,
            platform_post_ids: { ...prevIds, [key]: result.id },
          }).eq("id", existing.id);
        }
      }
    }

    return json({
      success: true,
      post_id: result.id,
      connection_id: connection.id,
      destination: connection.connection_type === "company"
        ? (connection.organization_name ?? "Company page")
        : (connection.profile_name ?? "Personal"),
    });
  } catch (err) {
    console.error("publish-social-post error", err);
    return json({ error: (err as Error).message }, 500);
  }
});

// ── Zernio publish (Instagram + Facebook) ─────────────────────────────────────
const ZERNIO_BASE = "https://zernio.com/api/v1";

function toPublicUrlZernio(entry: unknown): string | null {
  if (typeof entry !== "string" || !entry) return null;
  if (/^https?:\/\//i.test(entry)) return entry;
  const base = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "");
  return `${base}/storage/v1/object/public/social-assets/${entry.replace(/^\/+/, "")}`;
}

async function publishViaZernio(args: {
  supabase: any;
  user_id: string;
  post: any;
  post_id: string;
  platform: string;
  content: string;
  connection: any;
}) {
  const { supabase, user_id, post, post_id, platform, content, connection } = args;

  const apiKey = Deno.env.get("ZERNIO_API_KEY");
  if (!apiKey) return json({ error: "ZERNIO_API_KEY not configured" }, 500);

  const externalAccountId = connection?.external_account_id;
  if (!externalAccountId) {
    const label = platform.charAt(0).toUpperCase() + platform.slice(1);
    return json({ error: `${label} is not connected via Zernio. Reconnect in Settings.` }, 400);
  }

  const mediaArr = Array.isArray(post.media_urls) ? post.media_urls : [];
  const media = mediaArr
    .map(toPublicUrlZernio)
    .filter((v: string | null): v is string => Boolean(v))
    .map((url: string) => ({ url }));

  const zernioPlatform = platform === "x" ? "twitter" : platform;

  const payload = {
    content,
    platforms: [{ platform: zernioPlatform, accountId: externalAccountId }],
    ...(media.length ? { media } : {}),
  };

  const r = await fetch(`${ZERNIO_BASE}/posts`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const text = await r.text();
  let parsed: any = {};
  try { parsed = JSON.parse(text); } catch { /* ignore */ }

  if (!r.ok) {
    console.error("[publish-social-post] Zernio error", r.status, text);
    const msg =
      parsed?.error?.message ?? parsed?.message ?? parsed?.error ??
      `Zernio rejected the publish (HTTP ${r.status}).`;
    return json({ error: String(msg) }, 400);
  }

  const zernioPostId: string | undefined = parsed?.id ?? parsed?.data?.id;
  const publishingAt = new Date().toISOString();

  if (post_id) {
    const { count: ciUpdated } = await supabase
      .from("content_items")
      .update({ status: "publishing" })
      .eq("id", post_id)
      .select("id", { count: "exact", head: true });

    if ((ciUpdated ?? 0) === 0) {
      const { error: rpcZernioErr } = await supabase.rpc("merge_zernio_post_id", {
        p_post_id: post_id,
        p_zernio_post_id: zernioPostId ?? null,
        p_accepted_at: publishingAt,
      });
      if (rpcZernioErr) {
        const { data: existing } = await supabase
          .from("social_posts").select("platform_post_ids").eq("id", post_id).maybeSingle();
        const prevIds = (existing?.platform_post_ids ?? {}) as Record<string, unknown>;
        await supabase.from("social_posts").update({
          status: "publishing",
          platform_post_ids: { ...prevIds, zernio_post_id: zernioPostId, zernio_accepted_at: publishingAt },
        }).eq("id", post_id);
      }
    } else {
      const { data: existing } = await supabase
        .from("social_posts")
        .select("id, platform_post_ids")
        .eq("source_content_item_id", post_id)
        .maybeSingle();
      if (existing) {
        const prevIds = (existing.platform_post_ids ?? {}) as Record<string, unknown>;
        await supabase.from("social_posts").update({
          status: "publishing",
          platform_post_ids: { ...prevIds, zernio_post_id: zernioPostId, zernio_accepted_at: publishingAt },
        }).eq("id", existing.id);
      }
    }
  }

  return json({
    success: true,
    pending: true,
    zernio_post_id: zernioPostId,
    connection_id: connection.id,
    destination: connection.profile_name ?? platform,
  });
}
