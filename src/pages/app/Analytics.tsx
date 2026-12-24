import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const C = {
  coral: "#FF6B5C", navy: "#14243D", paper: "#F7F5F1",
  warmPaper: "#F4F2ED", white: "#FFFFFF", ink: "#15171C",
  muted: "#6B6B6B", sage: "#B8C5A6", taupe: "#D8CEBD", border: "#E8E4DD",
};
const card: React.CSSProperties = { background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 24, marginBottom: 16 };
const sectionLabel: React.CSSProperties = { fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 14 };
const h1Style: React.CSSProperties = { fontFamily: "'DM Sans Variable',sans-serif", fontSize: 28, fontWeight: 700, color: C.ink, marginBottom: 4 };

type Post = {
  id: string;
  platforms: string[] | null;
  content_by_platform: Record<string, string> | null;
  pillar: string | null;
  status: string;
  published_at: string | null;
  topic: string | null;
  platform_post_ids: unknown;
};

type Analytic = {
  post_id: string | null;
  platform: string | null;
  impressions: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  engagement_rate: number | null;
  fetched_at: string;
};

type Strategy = {
  content_pillars?: unknown;
  strength_score?: number | null;
};

type LearningRecord = {
  id: string;
  read_day: number;
  version_a_label: string | null;
  version_b_label: string | null;
  test_variable: string | null;
  summary: string;
  evidence_strength: "early" | "moderate" | "strong";
  what_changed: string | null;
  created_at: string;
};

type ProfileGoal = {
  onboarding_goal: string | null;
  onboarding_timeframe_days: number | null;
};

function platformEmoji(platform: string | null) {
  const p = (platform ?? "").toLowerCase();
  if (p.includes("linkedin")) return "💼";
  if (p.includes("instagram")) return "📸";
  if (p.includes("facebook")) return "📘";
  return "📄";
}

function postHook(post: Post, maxLen = 60): string {
  if (!post.content_by_platform) return "Untitled post";
  const vals = Object.values(post.content_by_platform);
  const text = vals[0] ?? "";
  return text.length > maxLen ? text.slice(0, maxLen) + "…" : text;
}

function MetricBox({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div style={{ background: C.warmPaper, borderRadius: 10, padding: "14px 16px" }}>
      <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 6 }}>
        {label}
      </div>
      <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 20, fontWeight: 700, color: highlight ? C.coral : C.ink }}>
        {value}
      </div>
    </div>
  );
}

function SkeletonCard() {
  return <div style={{ ...card, height: 80, background: C.border, opacity: 0.4 }} />;
}

const evidencePill: Record<string, { bg: string; color: string; label: string }> = {
  early:    { bg: "#FEF9ED", color: "#B45309", label: "Early read — day 7" },
  moderate: { bg: "#F0FDF4", color: "#16A34A", label: "Moderate evidence" },
  strong:   { bg: "#EFF6FF", color: "#2563EB", label: "Strong evidence" },
};

function WhatWeLearned({
  records, running, onRunReads, posts,
}: {
  records: LearningRecord[];
  running: boolean;
  onRunReads: () => void;
  posts: Post[];
}) {
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const hasEligiblePost = posts.some(
    (p) => p.status === "published" && p.published_at && new Date(p.published_at).getTime() <= sevenDaysAgo
  );

  const RunReadsBtn = ({ variant }: { variant: "header" | "primary" }) => {
    const isHeader = variant === "header";
    if (isHeader) {
      return (
        <button
          onClick={hasEligiblePost ? onRunReads : undefined}
          disabled={running || !hasEligiblePost}
          title={!hasEligiblePost ? "Available after posts are 7 days old" : undefined}
          style={{
            height: 32, padding: "0 14px", borderRadius: 8,
            border: `1.5px solid ${C.border}`, background: C.white,
            fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 600,
            cursor: (running || !hasEligiblePost) ? "default" : "pointer", display: "flex", alignItems: "center",
            gap: 6, opacity: (running || !hasEligiblePost) ? 0.4 : 1, color: C.ink,
          }}
        >
          <span style={{ display: "inline-block", animation: running ? "spin 1s linear infinite" : "none" }}>↻</span>
          {running ? "Reading…" : "Run reads"}
        </button>
      );
    }
    return (
      <button
        onClick={hasEligiblePost ? onRunReads : undefined}
        disabled={running || !hasEligiblePost}
        style={{
          background: hasEligiblePost ? C.coral : C.border,
          color: hasEligiblePost ? "#fff" : C.muted,
          border: "none", borderRadius: 8,
          padding: "10px 18px", fontFamily: "'DM Sans Variable',sans-serif",
          fontSize: 13, fontWeight: 600,
          cursor: (running || !hasEligiblePost) ? "default" : "pointer",
          opacity: running ? 0.7 : 1,
        }}
        title={!hasEligiblePost ? "Available after posts are 7 days old" : undefined}
      >
        {running ? "Running reads…" : hasEligiblePost ? "Check for reads now" : "Available after day 7"}
      </button>
    );
  };

  if (records.length === 0) {
    return (
      <div style={card}>
        <div style={{ marginBottom: 14 }}>
          <div style={sectionLabel}>What we learned</div>
        </div>
        <div style={{ background: C.warmPaper, borderRadius: 12, padding: "24px 20px", textAlign: "center" as const }}>
          <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 15, fontWeight: 600, color: C.ink, marginBottom: 8 }}>
            Nothing here yet.
          </p>
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, marginBottom: 16, maxWidth: 380, margin: "0 auto 16px" }}>
            Reads run automatically on day 7 and day 14 after each post publishes.
            Once your posts have been live for a week, your first insight appears here.
          </p>
          <RunReadsBtn variant="primary" />
        </div>
      </div>
    );
  }

  return (
    <div style={card}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 20 }}>
        <div style={{ ...sectionLabel, marginBottom: 0 }}>What we learned</div>
        <RunReadsBtn variant="header" />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {records.map((rec) => {
          const pill = evidencePill[rec.evidence_strength] ?? evidencePill.early;
          const readDate = new Date(rec.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
          return (
            <div
              key={rec.id}
              style={{
                borderRadius: 12,
                border: `1.5px solid ${C.border}`,
                overflow: "hidden",
              }}
            >
              {/* Card header */}
              <div style={{ background: C.warmPaper, padding: "12px 18px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" as const }}>
                <span style={{
                  fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700,
                  letterSpacing: "0.07em", color: C.navy, background: "rgba(20,36,61,0.08)",
                  borderRadius: 20, padding: "3px 10px",
                }}>
                  Day {rec.read_day} read
                </span>
                <span style={{
                  fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 600,
                  borderRadius: 20, padding: "3px 10px",
                  background: pill.bg, color: pill.color,
                }}>
                  {pill.label}
                </span>
                <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: C.muted, marginLeft: "auto" }}>
                  {readDate}
                </span>
              </div>

              {/* Versions compared */}
              {(rec.version_a_label || rec.version_b_label) && (
                <div style={{ padding: "10px 18px", borderBottom: `1px solid ${C.border}`, display: "flex", gap: 16 }}>
                  {rec.version_a_label && (
                    <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted }}>
                      <strong style={{ color: C.ink }}>A:</strong> {rec.version_a_label}
                    </span>
                  )}
                  {rec.version_b_label && (
                    <>
                      <span style={{ color: C.border }}>vs</span>
                      <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted }}>
                        <strong style={{ color: C.ink }}>B:</strong> {rec.version_b_label}
                      </span>
                    </>
                  )}
                </div>
              )}

              {/* Summary */}
              <div style={{ padding: "16px 18px" }}>
                <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.ink, lineHeight: 1.65, margin: "0 0 12px" }}>
                  {rec.summary}
                </p>
                {rec.what_changed && (
                  <div style={{ background: "rgba(255,107,92,0.06)", border: `1px solid rgba(255,107,92,0.2)`, borderRadius: 8, padding: "10px 14px" }}>
                    <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", color: C.coral, display: "block", marginBottom: 4 }}>
                      NEXT MONTH
                    </span>
                    <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink, margin: 0, lineHeight: 1.5 }}>
                      {rec.what_changed}
                    </p>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Analytics() {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const navigate = useNavigate();
  const [posts, setPosts] = useState<Post[]>([]);
  const [analytics, setAnalytics] = useState<Analytic[]>([]);
  const [strategy, setStrategy] = useState<Strategy | null>(null);
  const [profileGoal, setProfileGoal] = useState<ProfileGoal | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [learnings, setLearnings] = useState<LearningRecord[]>([]);
  const [runningReads, setRunningReads] = useState(false);

  const loadData = useCallback(async () => {
    if (!user) return;
    const stratQ = supabase.from("strategies").select("content_pillars,strength_score");
    const [postsRes, contentItemsRes, analyticsRes, strategyRes, profileRes] = await Promise.all([
      (brandId ? supabase.from("social_posts").select("id,platforms,content_by_platform,pillar,status,published_at,topic,platform_post_ids").eq("brand_id", brandId) : supabase.from("social_posts").select("id,platforms,content_by_platform,pillar,status,published_at,topic,platform_post_ids").eq("user_id", user.id)).order("created_at", { ascending: false }).limit(1000),
      (brandId ? supabase.from("content_items").select("id,platform,body,status,published_at,topic").eq("brand_id", brandId) : supabase.from("content_items").select("id,platform,body,status,published_at,topic").eq("user_id", user.id)).order("created_at", { ascending: false }).limit(1000),
      (brandId ? supabase.from("social_analytics").select("post_id,platform,impressions,reach,likes,comments,shares,engagement_rate,fetched_at").eq("brand_id", brandId) : supabase.from("social_analytics").select("post_id,platform,impressions,reach,likes,comments,shares,engagement_rate,fetched_at").eq("user_id", user.id)).order("fetched_at", { ascending: false }).limit(1000),
      (brandId ? stratQ.eq("brand_id", brandId) : stratQ.eq("user_id", user.id)).maybeSingle(),
      supabase.from("profiles").select("onboarding_goal,onboarding_timeframe_days").eq("id", user.id).maybeSingle(),
    ]);
    const ciPosts: Post[] = (contentItemsRes.data ?? []).map((ci: any) => ({
      id: ci.id,
      platforms: [ci.platform ?? "linkedin"],
      content_by_platform: { [ci.platform ?? "linkedin"]: ci.body ?? "" },
      pillar: null,
      status: ci.status ?? "draft",
      published_at: ci.published_at ?? null,
      topic: ci.topic ?? null,
      platform_post_ids: null,
    }));
    const allPosts = [...(postsRes.data ?? []) as Post[], ...ciPosts];
    setPosts(allPosts);
    setAnalytics((analyticsRes.data ?? []) as Analytic[]);
    setStrategy(strategyRes.data as Strategy | null);
    setProfileGoal((profileRes.data as ProfileGoal | null) ?? null);

    // Load learning records (what we learned)
    const learningQ = supabase
      .from("learning_records")
      .select("id,read_day,version_a_label,version_b_label,test_variable,summary,evidence_strength,what_changed,created_at");
    const { data: learningData } = await (brandId
      ? learningQ.eq("brand_id", brandId)
      : learningQ.eq("user_id", user.id)
    ).order("created_at", { ascending: false }).limit(100);
    setLearnings((learningData ?? []) as LearningRecord[]);
  }, [user, brandId]);

  const runReads = useCallback(async () => {
    if (!user || runningReads) return;
    setRunningReads(true);
    try {
      const { data, error } = await supabase.functions.invoke("run-test-read", {
        body: { force: false, ...(brandId ? { brand_id: brandId } : {}) },
      });
      if (error) throw error;
      const records = (data?.records ?? []) as LearningRecord[];
      setLearnings(records);
      if ((data?.processed ?? 0) === 0) {
        toast.info("No posts due for a read yet — check back after day 7.");
      } else {
        toast.success(`${data.processed} read${data.processed !== 1 ? "s" : ""} complete.`);
      }
    } catch (e: any) {
      toast.error("Could not run reads", { description: e?.message });
    } finally {
      setRunningReads(false);
    }
  }, [user, brandId, runningReads]);

  // Fetch fresh analytics from all connected platforms (Zernio + LinkedIn direct),
  // then reload DB rows so the UI reflects real numbers.
  const syncAnalytics = useCallback(async (forceRefresh = false) => {
    if (!user) return;
    setSyncing(true);
    try {
      await supabase.functions.invoke("fetch-social-analytics", {
        body: { days: 30, forceRefresh, ...(brandId ? { brand_id: brandId } : {}) },
      });
      // Reload DB data after sync so UI shows updated numbers
      await loadData();
    } catch (e: any) {
      toast.error("Analytics sync failed", { description: e?.message ?? "Could not refresh analytics" });
    } finally {
      setSyncing(false);
    }
  }, [user, loadData, brandId]);

  useEffect(() => {
    if (!user) return;
    // Clear stale brand data immediately on brand switch.
    setPosts([]); setAnalytics([]); setStrategy(null); setProfileGoal(null); setLearnings([]);
    setLoading(true);
    let cancelled = false;
    loadData()
      .finally(() => { if (!cancelled) setLoading(false); })
      .then(() => { if (!cancelled) syncAnalytics(false); }); // sync in background after first render
    return () => { cancelled = true; };
  }, [user, loadData]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) {
    return (
      <div className="px-4 sm:px-6 lg:px-10 py-8" style={{ background: C.paper, minHeight: "100vh" }}>
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  const publishedPosts = posts.filter((p) => p.status === "published");
  const pendingApproval = posts.filter((p) => p.status === "pending_approval");
  const totalImpressions = analytics.reduce((s, a) => s + (a.impressions ?? 0), 0);
  const engValues = analytics.map((a) => a.engagement_rate).filter((v): v is number => v != null);
  const avgEngagement = engValues.length ? engValues.reduce((a, b) => a + b, 0) / engValues.length : 0;

  // Goal metric: report real published post count (never conflate posts with customers).
  const goalValue = publishedPosts.length > 0
    ? `${publishedPosts.length} published`
    : "—";

  // analytics is ordered fetched_at DESC — keep the FIRST (newest) row per post_id.
  const analyticsMap = new Map<string, Analytic>();
  for (const a of analytics) {
    if (a.post_id && !analyticsMap.has(a.post_id)) analyticsMap.set(a.post_id, a);
  }

  const abPosts = publishedPosts.slice(0, 2);

  const topPost = publishedPosts.reduce<Post | null>((best, p) => {
    const a = analyticsMap.get(p.id);
    const bestA = best ? analyticsMap.get(best.id) : null;
    if (!a) return best;
    if (!bestA) return p;
    return (a.impressions ?? 0) > (bestA.impressions ?? 0) ? p : best;
  }, null);
  const topPostAnalytics = topPost ? (analyticsMap.get(topPost.id) ?? null) : null;

  const abWinner = (() => {
    if (abPosts.length < 2) return null;
    const a0 = analyticsMap.get(abPosts[0].id);
    const a1 = analyticsMap.get(abPosts[1].id);
    const e0 = a0?.engagement_rate ?? 0;
    const e1 = a1?.engagement_rate ?? 0;
    if (e0 === 0 && e1 === 0) return null;
    return e0 >= e1 ? 0 : 1;
  })();

  return (
    <div className="px-4 sm:px-6 lg:px-10 py-8" style={{ background: C.paper, minHeight: "100vh" }}>
      <div style={{ maxWidth: 900, margin: "0 auto" }}>
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 mb-8">
          <div>
            <h1 style={{ ...h1Style, marginBottom: 4 }}>Growth</h1>
            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, margin: 0 }}>
              Results from your content. I read the data so you do not have to.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0 mt-1">
            <button
              onClick={() => navigate("/app/retro")}
              style={{
                display: "flex", alignItems: "center", gap: 6,
                background: C.navy, border: "none",
                borderRadius: 8, padding: "8px 14px", cursor: "pointer",
                fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, fontWeight: 600,
                color: "#fff",
              }}
            >
              Monthly Retro
            </button>
            <button
              onClick={() => syncAnalytics(true)}
              disabled={syncing}
              style={{
                display: "flex", alignItems: "center", gap: 6,
                background: C.white, border: `1.5px solid ${C.border}`,
                borderRadius: 8, padding: "8px 14px", cursor: syncing ? "default" : "pointer",
                fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, fontWeight: 600,
                color: syncing ? C.muted : C.ink, opacity: syncing ? 0.7 : 1,
              }}
            >
              <span style={{ display: "inline-block", animation: syncing ? "spin 1s linear infinite" : "none", fontSize: 14 }}>↻</span>
              {syncing ? "Syncing…" : "Refresh"}
            </button>
          </div>
        </div>
        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>

        {/* Next move banner */}
        {pendingApproval.length > 0 ? (
          <div style={{ background: C.coral, borderRadius: 12, padding: "14px 20px", marginBottom: 24, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: "#fff" }}>
              {pendingApproval.length} post{pendingApproval.length !== 1 ? "s" : ""} need your approval.
            </span>
            <button
              onClick={() => navigate("/app/social")}
              style={{ background: "rgba(255,255,255,0.2)", color: "#fff", border: "none", borderRadius: 8, padding: "8px 16px", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 700, fontSize: 13, cursor: "pointer" }}
            >
              Review posts
            </button>
          </div>
        ) : publishedPosts.length === 0 ? (
          <div style={{ background: C.navy, borderRadius: 12, padding: "14px 20px", marginBottom: 24 }}>
            <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: "rgba(255,255,255,0.8)" }}>
              Your first content goes live soon. Results appear here after posts publish.
            </span>
          </div>
        ) : null}

        {/* 4-stat row */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 16, marginBottom: 24 }}>
          <MetricBox label="Published" value={String(publishedPosts.length)} />
          <MetricBox label="Impressions" value={totalImpressions.toLocaleString()} />
          <MetricBox label="Engagement" value={avgEngagement > 0 ? `${avgEngagement.toFixed(1)}%` : "—"} highlight={avgEngagement > 2} />
          <MetricBox label="Goal" value={goalValue} />
        </div>

        {/* A/B test card */}
        <div style={card}>
          <div style={sectionLabel}>A/B test</div>
          {abPosts.length < 2 ? (
            <div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                {[0, 1].map((i) => {
                  const post = abPosts[i];
                  return (
                    <div key={`ab-slot-${i}-${post?.id ?? "empty"}`} style={{ background: C.paper, borderRadius: 12, padding: 20, border: `1.5px solid ${C.border}` }}>
                      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, margin: "0 0 12px", fontStyle: "italic" }}>
                        {post ? postHook(post) : "Waiting for data"}
                      </p>
                      <div style={{ display: "flex", gap: 16 }}>
                        <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, color: C.muted }}>
                          Impressions: {post ? (analyticsMap.get(post.id)?.impressions?.toLocaleString() ?? "—") : "—"}
                        </span>
                        <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, color: C.muted }}>
                          Engagement: {post ? (analyticsMap.get(post.id)?.engagement_rate != null ? `${analyticsMap.get(post.id)!.engagement_rate!.toFixed(1)}%` : "—") : "—"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 14, flexWrap: "wrap", gap: 10 }}>
                <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: 0 }}>
                  {abPosts.length === 0
                    ? "Publish your first 2 posts to unlock A/B comparison."
                    : "Publish one more post to unlock A/B comparison."}
                </p>
                <button
                  onClick={() => navigate("/app/content")}
                  style={{ background: C.coral, color: "#fff", border: "none", borderRadius: 8, padding: "8px 16px", fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  Create a post →
                </button>
              </div>
            </div>
          ) : (
            <div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 14 }}>
                {abPosts.map((post, i) => {
                  const a = analyticsMap.get(post.id);
                  const isLeading = abWinner === i;
                  return (
                    <div
                      key={post.id}
                      style={{
                        background: C.paper,
                        borderRadius: 12,
                        padding: 20,
                        border: isLeading ? `1.5px solid ${C.navy}` : `1.5px solid ${C.border}`,
                      }}
                    >
                      {isLeading && (
                        <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, background: C.navy, color: "#fff", borderRadius: 20, padding: "2px 10px", display: "inline-block", marginBottom: 8 }}>
                          Leading
                        </span>
                      )}
                      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink, margin: "0 0 12px", lineHeight: 1.5 }}>
                        {postHook(post)}
                      </p>
                      <div style={{ display: "flex", gap: 16 }}>
                        <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, color: C.muted }}>
                          {a?.impressions?.toLocaleString() ?? "—"} impressions
                        </span>
                        <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 13, color: C.muted }}>
                          {a?.engagement_rate != null ? `${a.engagement_rate.toFixed(1)}%` : "—"} eng
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
              {abWinner === null ? (
                <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: 0 }}>
                  Analytics syncing — log your post metrics in Social → Reports to see the leader emerge.
                </p>
              ) : (
                <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, margin: 0 }}>
                  MOXIEMO is tracking your post performance. The leading post shows the angle resonating most.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Top post */}
        {publishedPosts.length === 0 ? (
          <div style={{ ...card, textAlign: "center" as const, padding: 48 }}>
            <p style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 18, color: C.ink, marginBottom: 12 }}>
              No published posts yet.
            </p>
            <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, marginBottom: 24 }}>
              Once your first post goes live, analytics will appear here.
            </p>
            <button
              onClick={() => navigate("/app/social")}
              style={{ background: C.coral, color: "#fff", border: "none", borderRadius: 10, padding: "12px 24px", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 700, fontSize: 14, cursor: "pointer" }}
            >
              Review posts
            </button>
          </div>
        ) : topPost ? (
          <div style={card}>
            <div style={sectionLabel}>Top post</div>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 20 }}>
              <span style={{ fontSize: 20 }}>{platformEmoji((topPost.platforms ?? [])[0])}</span>
              <div>
                <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.ink, lineHeight: 1.6, margin: "0 0 6px" }}>
                  {postHook(topPost, 120)}
                </p>
                {topPost.published_at && (
                  <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted }}>
                    Published {new Date(topPost.published_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                  </span>
                )}
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
              <MetricBox label="Impressions" value={topPostAnalytics?.impressions?.toLocaleString() ?? "—"} />
              <MetricBox label="Engagement" value={topPostAnalytics?.engagement_rate != null ? `${topPostAnalytics.engagement_rate.toFixed(1)}%` : "—"} highlight={(topPostAnalytics?.engagement_rate ?? 0) > 2} />
              <MetricBox label="Likes" value={topPostAnalytics?.likes?.toLocaleString() ?? "—"} />
            </div>
          </div>
        ) : null}

        {/* What we learned */}
        <WhatWeLearned
          records={learnings}
          running={runningReads}
          onRunReads={runReads}
          posts={posts}
        />
      </div>
    </div>
  );
}
