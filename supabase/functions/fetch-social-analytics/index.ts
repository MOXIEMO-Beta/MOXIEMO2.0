// Fetches post analytics from Zernio (Instagram, Facebook, X, LinkedIn via Zernio)
// and from linkedin-member-analytics (personal LinkedIn direct token).
// Writes results into social_analytics table keyed on (user_id, post_id, platform).
// Returns aggregated overview: impressions, reach, likes, comments, shares, engagementRate.
//
// Called by the Analytics page on load. 15-minute cache via fetched_at column.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { requireAuth, unauthorizedResponse } from "../_shared/auth-guard.ts";

const cors = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const ZERNIO_BASE = "https://zernio.com/api/v1";
const CACHE_TTL_MS = 15 * 60 * 1000;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const authUser = await requireAuth(req);
  if (!authUser) return unauthorizedResponse();

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const zernioKey = Deno.env.get("ZERNIO_API_KEY");

    const authHeader = req.headers.get("authorization") ?? "";
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient(supabaseUrl, serviceKey);

    const { data: userData } = await userClient.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) return json(401, { error: "unauthorized" });

    const body = await req.json().catch(() => ({}));
    const days: number = Number(body?.days ?? 30);
    const forceRefresh: boolean = body?.forceRefresh === true;

    // Resolve the user's primary brand once — all subsequent queries use brand_id
    // when available, falling back to user_id for accounts without a brand.
    const { data: brandRow } = await admin
      .from("brands")
      .select("id")
      .eq("owner_id", userId)
      .limit(1)
      .maybeSingle();
    const brandId: string | null = brandRow?.id ?? null;

    // Helper: scope a social_posts query to this user's posts (brand or personal)
    function scopePosts(q: any) {
      return brandId ? q.eq("brand_id", brandId) : q.eq("user_id", userId);
    }

    // Helper: extra field to include in social_analytics upsert rows
    const brandScope = brandId ? { brand_id: brandId } : {};

    // Check if we have fresh data already (15-min TTL).
    // Always bypass cache if any published post has no analytics row yet.
    if (!forceRefresh) {
      const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      const analyticsQ = brandId
        ? admin.from("social_analytics").select("fetched_at, post_id").eq("brand_id", brandId)
        : admin.from("social_analytics").select("fetched_at, post_id").eq("user_id", userId);
      const { data: recentAnalytics } = await analyticsQ
        .order("fetched_at", { ascending: false })
        .limit(100);

      if (recentAnalytics && recentAnalytics.length > 0) {
        const mostRecentFetch = new Date(recentAnalytics[0].fetched_at).getTime();
        const age = Date.now() - mostRecentFetch;
        if (age < CACHE_TTL_MS) {
          // Check if any published post in the window has no analytics row
          const { data: publishedPosts } = await scopePosts(
            admin.from("social_posts").select("id").eq("status", "published").gte("published_at", cutoff)
          );
          const analyzedIds = new Set((recentAnalytics).map((r: any) => r.post_id));
          const hasUncovered = (publishedPosts ?? []).some((p: any) => !analyzedIds.has(p.id));
          if (!hasUncovered) {
            return json(200, { cached: true, message: "Using cached analytics data" });
          }
        }
      }
    }

    // Load this user's social connections (Zernio-connected ones have external_account_id)
    const { data: connections } = await admin
      .from("social_connections")
      .select("id, platform, connection_type, external_account_id, external_provider, access_token")
      .eq("user_id", userId);

    const zernioConnections = (connections ?? []).filter(
      (c: any) => c.external_provider === "zernio" && c.external_account_id,
    );
    const directLinkedInConn = (connections ?? []).find(
      (c: any) => c.platform === "linkedin" && c.external_provider !== "zernio" && c.access_token,
    );

    const fetchedAt = new Date().toISOString();
    const fromDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
      .toISOString()
      .split("T")[0];
    const toDate = new Date().toISOString().split("T")[0];

    let totalImpressions = 0;
    let totalReach = 0;
    let totalLikes = 0;
    let totalComments = 0;
    let totalShares = 0;
    let engagementRates: number[] = [];
    const upsertRows: any[] = [];

    // ── Zernio analytics (Instagram, Facebook, X, LinkedIn via Zernio) ──────────
    if (zernioKey && zernioConnections.length > 0) {
      // Fetch post-level analytics from Zernio
      const accountIds = zernioConnections
        .map((c: any) => c.external_account_id)
        .join(",");

      const url = new URL(`${ZERNIO_BASE}/analytics`);
      url.searchParams.set("accountId", accountIds);
      url.searchParams.set("fromDate", fromDate);
      url.searchParams.set("toDate", toDate);
      url.searchParams.set("limit", "100");

      const r = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${zernioKey}` },
      });

      if (r.ok) {
        const data = await r.json().catch(() => ({}));
        const posts: any[] = data?.posts ?? [];

        // Collect all Zernio post IDs first, then batch-resolve to our internal IDs
        // in a single query instead of one query per post (eliminates N+1).
        const zernioIdToPlatform: Map<string, string> = new Map();
        for (const post of posts) {
          const pid = post.postId ?? post.latePostId;
          if (pid) {
            const platform = String(post.platform ?? "").toLowerCase() === "twitter"
              ? "x"
              : String(post.platform ?? "").toLowerCase();
            zernioIdToPlatform.set(String(pid), platform);
          }
        }

        // Single batch query: find all our social_posts that contain any of these Zernio IDs
        const allZernioIds = [...zernioIdToPlatform.keys()];
        const zernioIdToOurId: Map<string, string> = new Map();
        if (allZernioIds.length > 0) {
          // Fetch all social_posts for this user/brand and filter in memory — avoids
          // per-row jsonb queries which Supabase can't batch with .contains().
          const { data: allSocialPosts } = await scopePosts(
            admin.from("social_posts").select("id, platform_post_ids")
          );
          for (const sp of allSocialPosts ?? []) {
            const pids = sp.platform_post_ids as Record<string, unknown> | null;
            if (!pids) continue;
            const zpid = String(pids.zernio_post_id ?? "");
            if (zpid && allZernioIds.includes(zpid)) {
              zernioIdToOurId.set(zpid, sp.id as string);
            }
          }
        }

        for (const post of posts) {
          const a = post.analytics ?? {};
          const platform = String(post.platform ?? "").toLowerCase() === "twitter"
            ? "x"
            : String(post.platform ?? "").toLowerCase();

          const zernioPostId = post.postId ?? post.latePostId;
          const ourPostId = zernioPostId ? (zernioIdToOurId.get(String(zernioPostId)) ?? null) : null;

          const impressions = Number(a.impressions ?? 0);
          const reach = Number(a.reach ?? 0);
          const likes = Number(a.likes ?? 0);
          const comments = Number(a.comments ?? 0);
          const shares = Number(a.shares ?? 0);
          const engRate = Number(a.engagementRate ?? 0);

          totalImpressions += impressions;
          totalReach += reach;
          totalLikes += likes;
          totalComments += comments;
          totalShares += shares;
          if (engRate > 0) engagementRates.push(engRate);

          if (ourPostId) {
            upsertRows.push({
              user_id: userId,
              post_id: ourPostId,
              platform,
              impressions,
              reach,
              likes,
              comments,
              shares,
              engagement_rate: engRate,
              fetched_at: fetchedAt,
              ...brandScope,
            });
          }
        }

        // Also fetch account-level insights per platform for overview stats
        for (const conn of zernioConnections) {
          const platform = String(conn.platform ?? "").toLowerCase();
          const accountId = conn.external_account_id;

          let insightUrl: string | null = null;
          if (platform === "instagram") {
            insightUrl = `${ZERNIO_BASE}/analytics/instagram/account-insights?accountId=${accountId}&fromDate=${fromDate}&toDate=${toDate}`;
          } else if (platform === "facebook") {
            insightUrl = `${ZERNIO_BASE}/analytics/facebook/page-insights?accountId=${accountId}&fromDate=${fromDate}&toDate=${toDate}`;
          } else if (platform === "linkedin" && conn.connection_type === "company") {
            insightUrl = `${ZERNIO_BASE}/analytics/linkedin/org-aggregate-analytics?accountId=${accountId}&fromDate=${fromDate}&toDate=${toDate}`;
          }

          if (insightUrl) {
            const ir = await fetch(insightUrl, {
              headers: { Authorization: `Bearer ${zernioKey}` },
            }).catch(() => null);
            // Account insights are supplementary — ignore failures
          }
        }
      }
    }

    // ── Direct LinkedIn personal analytics ──────────────────────────────────────
    if (directLinkedInConn) {
      const liToken = directLinkedInConn.access_token as string;
      const liHeaders = {
        Authorization: `Bearer ${liToken}`,
        "LinkedIn-Version": "202606",
        "X-Restli-Protocol-Version": "2.0.0",
      };

      // 1. Fetch aggregate member totals for overview stats
      try {
        const liRes = await fetch(`${supabaseUrl}/functions/v1/linkedin-member-analytics`, {
          method: "POST",
          headers: { Authorization: authHeader, apikey: anonKey, "Content-Type": "application/json" },
          body: JSON.stringify({ days }),
        });
        if (liRes.ok) {
          const liData = await liRes.json().catch(() => ({}));
          if (liData && !liData.reauth_required && !liData.rate_limited) {
            totalImpressions += Number(liData.impressions ?? 0);
            totalReach += Number(liData.reach ?? 0);
            totalLikes += Number(liData.reactions ?? 0);
            totalComments += Number(liData.comments ?? 0);
            totalShares += Number(liData.reposts ?? 0);
            const liEng = Number(liData.engagementPct ?? 0);
            if (liEng > 0) engagementRates.push(liEng);
          }
        }
      } catch { /* non-blocking */ }

      // 2. Per-post stats using ugcPostStatistics — fetch for every social_post
      //    that has a linkedin platform_post_id and was published within the window.
      try {
        const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
        const { data: liPosts } = await scopePosts(
          admin
            .from("social_posts")
            .select("id, platform_post_ids, published_at")
            .eq("status", "published")
            .gte("published_at", cutoff)
        );

        for (const sp of liPosts ?? []) {
          const pids = sp.platform_post_ids as Record<string, unknown> | null;
          if (!pids) continue;

          // LinkedIn URN stored as { linkedin: "urn:li:share:..." } or { linkedin: "urn:li:ugcPost:..." }
          const urn = String(pids.linkedin ?? pids.linkedin_post_id ?? "");
          if (!urn.startsWith("urn:li:")) continue;

          // LinkedIn stat endpoints differ by URN type:
          // ugcPost URN → /v2/ugcPostStatistics?q=ugcPost&ugcPost=<urn>
          // share URN   → /v2/shareStatistics?q=shares&shares=List(<urn>)
          const isUgc = urn.startsWith("urn:li:ugcPost:");
          const isShare = urn.startsWith("urn:li:share:");

          let el: Record<string, unknown> = {};

          if (isUgc) {
            const r = await fetch(
              `https://api.linkedin.com/v2/ugcPostStatistics?q=ugcPost&ugcPost=${encodeURIComponent(urn)}`,
              { headers: liHeaders }
            ).catch(() => null);
            console.log("[fetch-social-analytics] ugcPost status", r?.status, urn);
            if (r?.ok) {
              const d = await r.json().catch(() => ({}));
              console.log("[fetch-social-analytics] ugcPost raw", JSON.stringify(d).slice(0, 400));
              el = (d?.elements ?? [])[0]?.totalShareStatistics ?? {};
            } else if (r) {
              const errText = await r.text().catch(() => "");
              console.warn("[fetch-social-analytics] ugcPost error", r.status, errText.slice(0, 200));
            }
          } else if (isShare) {
            // Restli 2.0: URN must NOT be URL-encoded inside List() — colons must stay as-is.
            // Try shareStatistics first, then fall back to ugcPostStatistics (some share URNs
            // are accepted by both endpoints depending on how the post was created).
            const shareUrl = `https://api.linkedin.com/v2/shareStatistics?q=shares&shares=List(${urn})`;
            const r = await fetch(shareUrl, { headers: liHeaders }).catch(() => null);
            console.log("[fetch-social-analytics] share status", r?.status, shareUrl);
            if (r?.ok) {
              const d = await r.json().catch(() => ({}));
              console.log("[fetch-social-analytics] share raw", JSON.stringify(d).slice(0, 400));
              el = (d?.elements ?? [])[0]?.totalShareStatistics ?? {};
            } else {
              const errText = r ? await r.text().catch(() => "") : "fetch failed";
              console.warn("[fetch-social-analytics] share error", r?.status, errText.slice(0, 200));
              // Fallback: try ugcPostStatistics with the share URN
              const r2 = await fetch(
                `https://api.linkedin.com/v2/ugcPostStatistics?q=ugcPost&ugcPost=${encodeURIComponent(urn)}`,
                { headers: liHeaders }
              ).catch(() => null);
              console.log("[fetch-social-analytics] share→ugc fallback status", r2?.status);
              if (r2?.ok) {
                const d = await r2.json().catch(() => ({}));
                console.log("[fetch-social-analytics] share→ugc fallback raw", JSON.stringify(d).slice(0, 400));
                el = (d?.elements ?? [])[0]?.totalShareStatistics ?? {};
              } else if (r2) {
                const e2 = await r2.text().catch(() => "");
                console.warn("[fetch-social-analytics] share→ugc fallback error", r2.status, e2.slice(0, 200));
              }
            }
          } else {
            // Unknown URN type — try ugcPost first, fall back to shareStatistics
            const r1 = await fetch(
              `https://api.linkedin.com/v2/ugcPostStatistics?q=ugcPost&ugcPost=${encodeURIComponent(urn)}`,
              { headers: liHeaders }
            ).catch(() => null);
            if (r1?.ok) {
              const d = await r1.json().catch(() => ({}));
              el = (d?.elements ?? [])[0]?.totalShareStatistics ?? {};
            } else {
              const r2 = await fetch(
                `https://api.linkedin.com/v2/shareStatistics?q=shares&shares=List(${encodeURIComponent(urn)})`,
                { headers: liHeaders }
              ).catch(() => null);
              if (r2?.ok) {
                const d = await r2.json().catch(() => ({}));
                el = (d?.elements ?? [])[0]?.totalShareStatistics ?? {};
              }
            }
          }

          console.log("[fetch-social-analytics] LinkedIn raw stats", { urn, el });
          const impressions = Number(el.impressionCount ?? el.uniqueImpressionsCount ?? 0);
          const likes = Number(el.likeCount ?? el.likesCount ?? 0);
          const comments = Number(el.commentCount ?? el.commentsCount ?? 0);
          const clicks = Number(el.clickCount ?? el.clicksCount ?? 0);
          const engagement = impressions > 0 ? Math.round(((likes + comments + clicks) / impressions) * 10000) / 100 : 0;
          // Always write the row — even if 0s (stats may arrive with delay).
          // A row with 0s is better than no row: it marks the post as "checked" so
          // the cache bypass doesn't fire on every load.
          upsertRows.push({
            user_id: userId,
            post_id: sp.id,
            platform: "linkedin",
            impressions,
            reach: impressions,
            likes,
            comments,
            shares: Number(el.shareCount ?? el.sharesCount ?? 0),
            engagement_rate: engagement,
            fetched_at: fetchedAt,
            ...brandScope,
          });
        }
      } catch (e) {
        console.error("[fetch-social-analytics] per-post LinkedIn stats failed", e);
      }
    }

    // Write all upsert rows to social_analytics
    if (upsertRows.length > 0) {
      await admin
        .from("social_analytics")
        .upsert(upsertRows, { onConflict: "user_id,post_id,platform" });
    }

    const avgEngagement = engagementRates.length
      ? engagementRates.reduce((a, b) => a + b, 0) / engagementRates.length
      : 0;

    return json(200, {
      ok: true,
      overview: {
        impressions: totalImpressions,
        reach: totalReach,
        likes: totalLikes,
        comments: totalComments,
        shares: totalShares,
        avgEngagementRate: Math.round(avgEngagement * 100) / 100,
      },
      postsUpdated: upsertRows.length,
      fetchedAt,
    });
  } catch (err) {
    console.error("[fetch-social-analytics]", err);
    return json(500, { error: String(err) });
  }
});
