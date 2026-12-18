// run-test-read
// Called by the UI or the daily pg_cron job. For each published post that is
// 7 or 14 days old, reads its latest analytics from social_analytics, writes a
// test_reads row, and synthesises a learning_record via the AI.
//
// Auth:
//   - User JWT: operates strictly on the caller's own account + verified brand_id.
//   - Service role key: may pass { user_id, brand_id? } OR { scheduled: true } to
//     process every (user_id, brand_id) with due day-7 / day-14 reads.
//
// Returns: { ok: true, processed: number, records: LearningRecord[] }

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

function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

const EVIDENCE_THRESHOLD_STRONG = 5;
const EVIDENCE_THRESHOLD_MODERATE = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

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
    signal: AbortSignal.timeout(25_000),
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
  const raw = (data.content?.[0]?.text ?? "{}")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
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

async function processUserBrandReads(
  admin: ReturnType<typeof createClient>,
  apiKey: string | undefined,
  userId: string,
  requestedBrandId: string | null,
  force: boolean,
): Promise<{ processed: number; records: Record<string, unknown>[] }> {
  // Resolve & verify brand ownership.
  let brandId: string | null = null;
  if (requestedBrandId) {
    const { data: verifiedBrand } = await admin
      .from("brands")
      .select("id")
      .eq("id", requestedBrandId)
      .eq("owner_id", userId)
      .maybeSingle();
    if (!verifiedBrand?.id) {
      throw new Error("forbidden_brand");
    }
    brandId = verifiedBrand.id;
  } else {
    const { data: brandRow } = await admin
      .from("brands")
      .select("id")
      .eq("owner_id", userId)
      .order("is_primary", { ascending: false })
      .limit(1)
      .maybeSingle();
    brandId = brandRow?.id ?? null;
  }

  function scopeQ<T>(q: T): T {
    return (brandId ? (q as any).eq("brand_id", brandId) : (q as any).eq("user_id", userId)) as T;
  }
  const brandScope = brandId ? { brand_id: brandId } : {};

  // Load strategy scoped by brand_id when present, fallback user_id.
  const stratQ = admin
    .from("strategies")
    .select("positioning_statement, brand_voice");
  const { data: strategyData } = await (brandId
    ? stratQ.eq("brand_id", brandId)
    : stratQ.eq("user_id", userId)
  ).maybeSingle();

  const now = Date.now();

  // Batch-fetch published posts, analytics, and existing reads (no N+1).
  const [postsRes, analyticsRes, existingReadsRes] = await Promise.all([
    scopeQ(
      admin
        .from("social_posts")
        .select("id, platforms, content_by_platform, topic, published_at, pillar")
        .eq("status", "published")
        .not("published_at", "is", null),
    ),
    scopeQ(
      admin
        .from("social_analytics")
        .select("post_id, platform, impressions, engagement_rate, likes, comments, shares, fetched_at")
        .order("fetched_at", { ascending: false }),
    ),
    scopeQ(
      admin
        .from("test_reads")
        .select("post_id, read_day"),
    ),
  ]);

  const posts = (postsRes as any).data ?? [];
  const allAnalytics = (analyticsRes as any).data ?? [];
  const existingReads = (existingReadsRes as any).data ?? [];

  const latestAnalyticsByPost = new Map<string, any>();
  for (const a of allAnalytics) {
    if (!a.post_id) continue;
    if (!latestAnalyticsByPost.has(a.post_id)) latestAnalyticsByPost.set(a.post_id, a);
  }
  const alreadyRead = new Set(existingReads.map((r: any) => `${r.post_id}:${r.read_day}`));

  type DueRead = { post: any; readDay: 7 | 14 };
  const dueReads: DueRead[] = [];

  for (const post of posts) {
    if (!post.published_at) continue;
    const ageDays = (now - new Date(post.published_at).getTime()) / DAY_MS;

    if (ageDays >= 7 && ageDays < 20 && !alreadyRead.has(`${post.id}:7`)) {
      dueReads.push({ post, readDay: 7 });
    }
    if (ageDays >= 14 && !alreadyRead.has(`${post.id}:14`)) {
      dueReads.push({ post, readDay: 14 });
    }
    if (force && ageDays >= 7) {
      if (!dueReads.find((d) => d.post.id === post.id && d.readDay === 7)) {
        dueReads.push({ post, readDay: 7 });
      }
      if (ageDays >= 14 && !dueReads.find((d) => d.post.id === post.id && d.readDay === 14)) {
        dueReads.push({ post, readDay: 14 });
      }
    }
  }

  if (dueReads.length === 0) {
    const { data: allRecords } = await scopeQ(
      admin
        .from("learning_records")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50),
    );
    return { processed: 0, records: allRecords ?? [] };
  }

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

  const { error: upsertReadsErr } = await admin
    .from("test_reads")
    .upsert(testReadRows, { onConflict: "post_id,read_day", ignoreDuplicates: false });
  if (upsertReadsErr) {
    console.error("[run-test-read] test_reads upsert failed:", upsertReadsErr.message);
    throw new Error(`test_reads_upsert_failed: ${upsertReadsErr.message}`);
  }

  const recordsByReadDay = new Map<number, DueRead[]>();
  for (const dr of dueReads) {
    if (!recordsByReadDay.has(dr.readDay)) recordsByReadDay.set(dr.readDay, []);
    recordsByReadDay.get(dr.readDay)!.push(dr);
  }

  const newLearnings: Array<Record<string, unknown>> = [];

  for (const [readDay, reads] of recordsByReadDay) {
    const pairs: DueRead[][] = [];
    const copy = [...reads];
    while (copy.length >= 2) pairs.push([copy.shift()!, copy.shift()!]);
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

      // Evidence strength reflects total measured published posts in this brand/read window
      // (not just pair.length, which is always 1 or 2).
      const strength = evidenceStrength(posts.length);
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

      newLearnings.push({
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
      });
    }
  }

  if (newLearnings.length > 0) {
    const { error: insertLearnErr } = await admin.from("learning_records").insert(newLearnings);
    if (insertLearnErr) {
      console.error("[run-test-read] learning_records insert failed:", insertLearnErr.message);
      throw new Error(`learning_records_insert_failed: ${insertLearnErr.message}`);
    }
  }

  const { data: allRecords } = await scopeQ(
    admin
      .from("learning_records")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50),
  );

  return { processed: dueReads.length, records: allRecords ?? [] };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json(401, { error: "unauthorized" });

  const admin = createClient(supabaseUrl, serviceKey);
  let body: any = {};
  try { body = await req.json(); } catch { /* empty body ok */ }

  const isServiceRole = timingSafeEqualStr(token, serviceKey);
  let userId: string | null = null;

  if (isServiceRole) {
    // Scheduled batch mode for daily pg_cron trigger.
    if (body?.scheduled === true && !body?.user_id) {
      const cutoff = new Date(Date.now() - 7 * DAY_MS).toISOString();
      const { data: candidates } = await admin
        .from("social_posts")
        .select("user_id, brand_id")
        .eq("status", "published")
        .not("published_at", "is", null)
        .lte("published_at", cutoff)
        .limit(1000);

      const targets = new Map<string, { userId: string; brandId: string | null }>();
      for (const row of candidates ?? []) {
        if (!row.user_id) continue;
        const key = `${row.user_id}:${row.brand_id ?? ""}`;
        if (!targets.has(key)) {
          targets.set(key, { userId: row.user_id, brandId: row.brand_id ?? null });
        }
      }

      let totalProcessed = 0;
      let accountsProcessed = 0;
      for (const t of targets.values()) {
        try {
          const res = await processUserBrandReads(admin, apiKey, t.userId, t.brandId, false);
          totalProcessed += res.processed;
          if (res.processed > 0) accountsProcessed++;
        } catch (err) {
          console.error("[run-test-read] scheduled target failed:", t.userId, err);
        }
      }
      return json(200, { ok: true, scheduled: true, accountsProcessed, processed: totalProcessed });
    }
    userId = typeof body?.user_id === "string" ? body.user_id : null;
  } else {
    // Strict JWT verification — never trust body.user_id from non-service callers.
    const { data: u, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !u?.user?.id) return json(401, { error: "unauthorized" });
    userId = u.user.id;
  }

  if (!userId) return json(401, { error: "unauthorized" });

  const requestedBrandId = typeof body?.brand_id === "string" && body.brand_id ? body.brand_id : null;
  const force: boolean = body?.force === true;

  try {
    const result = await processUserBrandReads(admin, apiKey, userId, requestedBrandId, force);
    return json(200, { ok: true, ...result });
  } catch (err) {
    if (err instanceof Error && err.message === "forbidden_brand") {
      return json(403, { error: "forbidden" });
    }
    console.error("[run-test-read] failed:", err);
    return json(500, { error: "failed_to_run_reads" });
  }
});
