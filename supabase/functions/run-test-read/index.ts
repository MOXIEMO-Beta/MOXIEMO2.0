// run-test-read
// Called by the UI or a cron job. For each published post that is 7 or 14 days old,
// reads its latest analytics from social_analytics, writes a test_reads row,
// and if two posts can be paired, synthesises a learning_record via the AI.
//
// Body: { user_id?: string, force?: boolean }
// When called from the UI the user_id is resolved from the JWT.
// When called from a cron job pass user_id explicitly with the service role.
//
// Returns: { processed: number, records: LearningRecord[] }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const cors = {
  "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

const EVIDENCE_THRESHOLD_STRONG = 5;
const EVIDENCE_THRESHOLD_MODERATE = 3;

function evidenceStrength(postCount: number): "early" | "moderate" | "strong" {
  if (postCount >= EVIDENCE_THRESHOLD_STRONG) return "strong";
  if (postCount >= EVIDENCE_THRESHOLD_MODERATE) return "moderate";
  return "early";
}

async function generateLearning(
  apiKey: string,
  posts: Array<{
    label: string;
    platform: string;
    hook: string;
    impressions: number | null;
    engagement_rate: number | null;
    likes: number | null;
    comments: number | null;
  }>,
  readDay: number,
  strategy: { positioning_statement?: string; brand_voice?: string } | null,
): Promise<{ summary: string; what_changed: string }> {
  const postLines = posts
    .map(
      (p, i) =>
        `Version ${String.fromCharCode(65 + i)} (${p.platform}): "${p.hook}"
  Impressions: ${p.impressions ?? "unknown"}
  Engagement: ${p.engagement_rate != null ? p.engagement_rate.toFixed(2) + "%" : "unknown"}
  Likes: ${p.likes ?? 0}  Comments: ${p.comments ?? 0}`,
    )
    .join("\n\n");

  const isEarly = readDay === 7;
  const prompt = `You are MOXIEMO's analytics brain. A founder is tracking how their content is performing. You have just run a day-${readDay} ${isEarly ? "early" : "final"} read on ${posts.length} published post${posts.length !== 1 ? "s" : ""}.

STRATEGY CONTEXT:
${strategy?.positioning_statement ? `Positioning: ${strategy.positioning_statement}` : ""}
${strategy?.brand_voice ? `Voice: ${strategy.brand_voice}` : ""}

POST DATA:
${postLines}

Write TWO things in JSON only. No preamble, no markdown.

{
  "summary": "2-3 sentences. Plain language. Name which version is leading (or if no data yet, say so honestly). Say what metric is driving it. If it is a day-7 read, note this is early data. Never use the word 'authentic' or 'innovative'.",
  "what_changed": "1 sentence. What MOXIEMO will adjust or watch next month based on this read. If evidence is too thin, say what would make the evidence stronger."
}`;

  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 400,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!resp.ok) {
    const t = await resp.text();
    throw new Error(`AI error ${resp.status}: ${t.slice(0, 200)}`);
  }
  const data = await resp.json();
  const raw = (data.content?.[0]?.text ?? "{}").trim();
  try {
    const parsed = JSON.parse(raw);
    return {
      summary: String(parsed.summary ?? "No summary generated."),
      what_changed: String(parsed.what_changed ?? ""),
    };
  } catch {
    return { summary: raw.slice(0, 500), what_changed: "" };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");

  // Resolve caller — JWT path (UI) or service-role body (cron)
  let userId: string | null = null;
  const authHeader = req.headers.get("Authorization") ?? "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");

  const admin = createClient(supabaseUrl, serviceKey);
  let body: any = {};
  try { body = await req.json(); } catch { /* empty body ok */ }

  if (jwt) {
    const { data: u } = await admin.auth.getUser(jwt);
    userId = u?.user?.id ?? null;
  }
  if (!userId && body?.user_id) userId = body.user_id;
  if (!userId) return json(401, { error: "unauthorized" });

  const force: boolean = body?.force === true;

  // Resolve brand — all queries use brand_id when present, user_id otherwise
  const { data: brandRow } = await admin
    .from("brands")
    .select("id")
    .eq("owner_id", userId)
    .limit(1)
    .maybeSingle();
  const brandId: string | null = brandRow?.id ?? null;

  function scopeQ(q: any) {
    return brandId ? q.eq("brand_id", brandId) : q.eq("user_id", userId);
  }
  const brandScope = brandId ? { brand_id: brandId } : {};

  // Load the user's strategy for context (strategy is always user-scoped)
  const { data: strategyData } = await admin
    .from("strategies")
    .select("positioning_statement, brand_voice")
    .eq("user_id", userId)
    .maybeSingle();

  const now = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;

  // Batch-fetch all published posts + their analytics in 2 queries (no N+1)
  const [postsRes, analyticsRes, existingReadsRes] = await Promise.all([
    scopeQ(
      admin
        .from("social_posts")
        .select("id, platforms, content_by_platform, topic, published_at, pillar")
        .eq("status", "published")
        .not("published_at", "is", null)
    ),
    scopeQ(
      admin
        .from("social_analytics")
        .select("post_id, platform, impressions, engagement_rate, likes, comments, shares, fetched_at")
        .order("fetched_at", { ascending: false })
    ),
    admin
      .from("test_reads")
      .select("post_id, read_day")
      .eq("user_id", userId),
  ]);

  const posts = postsRes.data ?? [];
  const allAnalytics = analyticsRes.data ?? [];
  const existingReads = existingReadsRes.data ?? [];

  // Build in-memory maps for O(1) lookup
  const latestAnalyticsByPost = new Map<string, typeof allAnalytics[number]>();
  for (const a of allAnalytics) {
    if (!a.post_id) continue;
    if (!latestAnalyticsByPost.has(a.post_id)) latestAnalyticsByPost.set(a.post_id, a);
  }
  const alreadyRead = new Set(existingReads.map((r) => `${r.post_id}:${r.read_day}`));

  // Determine which posts are due for a read
  type DueRead = { post: typeof posts[number]; readDay: 7 | 14 };
  const dueReads: DueRead[] = [];

  for (const post of posts) {
    if (!post.published_at) continue;
    const ageMs = now - new Date(post.published_at).getTime();
    const ageDays = ageMs / DAY_MS;

    // Day-7 read: post is 7–20 days old
    if (ageDays >= 7 && ageDays < 20 && !alreadyRead.has(`${post.id}:7`)) {
      dueReads.push({ post, readDay: 7 });
    }
    // Day-14 read: post is 14+ days old
    if (ageDays >= 14 && !alreadyRead.has(`${post.id}:14`)) {
      dueReads.push({ post, readDay: 14 });
    }
    // force=true re-runs all reads for the user (admin/debug use)
    if (force) {
      if (!dueReads.find((d) => d.post.id === post.id && d.readDay === 7)) {
        dueReads.push({ post, readDay: 7 });
      }
      if (!dueReads.find((d) => d.post.id === post.id && d.readDay === 14)) {
        dueReads.push({ post, readDay: 14 });
      }
    }
  }

  if (dueReads.length === 0) {
    return json(200, { ok: true, processed: 0, records: [] });
  }

  // Batch-write test_reads rows (upsert to handle force=true)
  const testReadRows = dueReads.map(({ post, readDay }) => {
    const a = latestAnalyticsByPost.get(post.id);
    const platform = ((post.platforms ?? [])[0] ?? "linkedin") as string;
    return {
      user_id: userId,
      post_id: post.id,
      platform,
      read_day: readDay,
      impressions: a?.impressions ?? null,
      engagement_rate: a?.engagement_rate ?? null,
      likes: a?.likes ?? null,
      comments: a?.comments ?? null,
      shares: a?.shares ?? null,
      read_at: new Date().toISOString(),
      ...brandScope,
    };
  });

  await admin
    .from("test_reads")
    .upsert(testReadRows, { onConflict: "post_id,read_day", ignoreDuplicates: false });

  // Synthesise learning_records — pair posts by pillar where possible,
  // otherwise write a single-post record. Group by readDay.
  const recordsByReadDay = new Map<number, DueRead[]>();
  for (const dr of dueReads) {
    if (!recordsByReadDay.has(dr.readDay)) recordsByReadDay.set(dr.readDay, []);
    recordsByReadDay.get(dr.readDay)!.push(dr);
  }

  const newLearnings: Array<Record<string, unknown>> = [];

  for (const [readDay, reads] of recordsByReadDay) {
    // Pair up posts: take first 2, rest go solo
    const pairs: DueRead[][] = [];
    const copy = [...reads];
    while (copy.length >= 2) pairs.push([copy.shift()!, copy.shift()!]);
    // Any leftover gets its own record
    for (const r of copy) pairs.push([r]);

    for (const pair of pairs) {
      const postsForAI = pair.map((dr) => {
        const a = latestAnalyticsByPost.get(dr.post.id);
        const platform = ((dr.post.platforms ?? [])[0] ?? "linkedin") as string;
        const cbp = (dr.post.content_by_platform ?? {}) as Record<string, string>;
        const text = cbp[platform] ?? cbp[Object.keys(cbp)[0] ?? ""] ?? "";
        const hook = text.slice(0, 120);
        return {
          label: dr.post.topic ?? hook.slice(0, 40) ?? "Post",
          platform,
          hook,
          impressions: a?.impressions ?? null,
          engagement_rate: a?.engagement_rate ?? null,
          likes: a?.likes ?? null,
          comments: a?.comments ?? null,
        };
      });

      let summary = "No analytics data available yet for this read.";
      let whatChanged = "";

      if (apiKey) {
        try {
          const result = await generateLearning(apiKey, postsForAI, readDay, strategyData);
          summary = result.summary;
          whatChanged = result.what_changed;
        } catch (e) {
          console.error("[run-test-read] AI error:", e);
          summary = "Could not generate summary — check back soon.";
        }
      }

      const totalPosts = pair.length;
      const strength = evidenceStrength(totalPosts);
      const metricsSnapshot = pair.reduce<Record<string, unknown>>((acc, dr) => {
        const a = latestAnalyticsByPost.get(dr.post.id);
        acc[dr.post.id] = {
          impressions: a?.impressions,
          engagement_rate: a?.engagement_rate,
          likes: a?.likes,
          comments: a?.comments,
        };
        return acc;
      }, {});

      const record: Record<string, unknown> = {
        user_id: userId,
        read_day: readDay,
        post_id_a: pair[0]?.post.id ?? null,
        post_id_b: pair[1]?.post.id ?? null,
        version_a_label: postsForAI[0]?.label ?? null,
        version_b_label: postsForAI[1]?.label ?? null,
        test_variable: "content approach",
        summary,
        evidence_strength: strength,
        what_changed: whatChanged,
        metrics_snapshot: metricsSnapshot,
        ...brandScope,
      };

      newLearnings.push(record);
    }
  }

  if (newLearnings.length > 0) {
    await admin.from("learning_records").insert(newLearnings);
  }

  // Return all learning_records for this user/brand so the UI can render them
  const { data: allRecords } = await scopeQ(
    admin
      .from("learning_records")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50)
  );

  return json(200, {
    ok: true,
    processed: dueReads.length,
    records: allRecords ?? [],
  });
});
