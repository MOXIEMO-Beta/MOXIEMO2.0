import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Check, TrendingUp, Eye, Heart, MessageCircle } from "lucide-react";
import ReportsTab from "@/components/social/ReportsTab";

const C = {
  coral: "#FF6B5C", navy: "#14243D", paper: "#F7F5F1",
  warmPaper: "#F4F2ED", white: "#FFFFFF", ink: "#15171C",
  muted: "#6B6B6B", sage: "#B8C5A6", taupe: "#D8CEBD", border: "#E8E4DD",
};
const btnPrimary: React.CSSProperties = {
  background: C.coral, color: "#fff", border: "none", borderRadius: 10,
  padding: "12px 24px", fontFamily: "'DM Sans Variable',sans-serif",
  fontWeight: 700, fontSize: 14, cursor: "pointer",
};
const btnSm: React.CSSProperties = {
  height: 32, padding: "0 14px", borderRadius: 8, border: `1.5px solid ${C.border}`,
  background: C.white, fontFamily: "'DM Sans Variable',sans-serif",
  fontSize: 12, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 4,
};

type Post = {
  id: string;
  platforms: string[] | null;
  content_by_platform: Record<string, string> | null;
  status: string;
  scheduled_at: string | null;
  published_at?: string | null;
  moxie_note?: string | null;
  topic?: string | null;
};

type Connection = {
  id: string;
  platform: string;
  profile_name: string | null;
  connection_type: string | null;
  expires_at: string | null;
};

type Analytics = {
  post_id: string;
  impressions: number | null;
  likes: number | null;
  comments: number | null;
  engagement_rate: number | null;
};

function platformEmoji(platform: string) {
  const p = platform.toLowerCase();
  if (p.includes("linkedin")) return "💼";
  if (p.includes("instagram")) return "📸";
  if (p.includes("facebook")) return "📘";
  return "📄";
}

function platformLabel(platform: string) {
  const p = platform.toLowerCase();
  if (p.includes("linkedin")) return "LinkedIn";
  if (p.includes("instagram")) return "Instagram";
  if (p.includes("facebook")) return "Facebook";
  return platform;
}

function statusColor(status: string): string {
  if (status === "pending_approval") return C.coral;
  if (status === "scheduled") return C.navy;
  if (status === "draft") return C.muted;
  if (status === "published") return "#16A34A";
  return C.muted;
}

function StatusPill({ status }: { status: string }) {
  const bg = statusColor(status);
  const label = status === "pending_approval" ? "Needs approval"
    : status === "published" ? "Published"
    : status === "scheduled" ? "Scheduled"
    : status.replace(/_/g, " ");
  return (
    <span style={{
      background: bg, color: "#fff", borderRadius: 20,
      padding: "3px 10px", fontSize: 11, fontWeight: 700,
      fontFamily: "'DM Sans Variable',sans-serif",
      textTransform: "capitalize" as const, letterSpacing: "0.04em",
    }}>
      {label}
    </span>
  );
}

export default function Social() {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const navigate = useNavigate();
  const [posts, setPosts] = useState<Post[]>([]);
  const [analytics, setAnalytics] = useState<Analytics[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [panelTab, setPanelTab] = useState<"queue" | "history" | "reports">("queue");
  const [queueFilter, setQueueFilter] = useState<"all" | "pending_approval" | "scheduled">("all");
  const [approving, setApproving] = useState(false);

  const loadData = useCallback(async () => {
    if (!user) return;
    const baseQ = () => {
      const q = supabase.from("social_posts").select("*");
      return brandId ? q.eq("brand_id", brandId) : q.eq("user_id", user.id);
    };
    const analyticsQ = brandId
      ? supabase.from("social_analytics").select("post_id,impressions,likes,comments,engagement_rate").eq("brand_id", brandId)
      : supabase.from("social_analytics").select("post_id,impressions,likes,comments,engagement_rate").eq("user_id", user.id);
    const connsQ = supabase.from("social_connections").select("id,platform,profile_name,connection_type,expires_at");
    const windowStart = new Date(); windowStart.setDate(windowStart.getDate() - 7);
    const windowEnd = new Date(); windowEnd.setDate(windowEnd.getDate() + 90);

    const [pendingRes, scheduledRes, publishedRes, analyticsRes, connsRes] = await Promise.all([
      // Needs approval — no scheduled_at
      baseQ().in("status", ["pending_approval", "draft"]).is("scheduled_at", null)
        .order("created_at", { ascending: false }).limit(100),
      // Scheduled upcoming
      baseQ().eq("status", "scheduled")
        .gte("scheduled_at", windowStart.toISOString())
        .lte("scheduled_at", windowEnd.toISOString())
        .order("scheduled_at", { ascending: true }).limit(200),
      // Published — for History tab
      baseQ().eq("status", "published")
        .order("published_at", { ascending: false }).limit(50),
      analyticsQ.limit(200),
      connsQ.eq("user_id", user.id),
    ]);

    // Queue = pending + scheduled (dedupe)
    const seen = new Set<string>();
    const queue: Post[] = [];
    for (const p of [...(pendingRes.data ?? []), ...(scheduledRes.data ?? [])]) {
      if (!seen.has(p.id)) { seen.add(p.id); queue.push(p as Post); }
    }
    // History = published
    const history: Post[] = (publishedRes.data ?? []) as Post[];
    // Merge all for selectedPost lookup
    const allSeen = new Set<string>();
    const all: Post[] = [];
    for (const p of [...queue, ...history]) {
      if (!allSeen.has(p.id)) { allSeen.add(p.id); all.push(p); }
    }
    setPosts(all);
    setAnalytics((analyticsRes.data ?? []) as Analytics[]);
    setConnections((connsRes.data ?? []) as Connection[]);
  }, [user, brandId]);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    loadData().finally(() => setLoading(false));
  }, [user, loadData]);

  const handleApprove = async () => {
    if (!selectedPost) return;
    setApproving(true);
    const { data, error } = await supabase.functions.invoke("publish-social-post", {
      body: { post_id: selectedPost.id, user_id: user?.id },
    });
    setApproving(false);
    if (error || data?.error) {
      toast.error(data?.error ?? error?.message ?? "Publish failed");
      return;
    }
    toast.success("Post published.");
    await loadData();
    setSelectedPost((p) => p ? { ...p, status: "published" } : p);
  };

  const hasLinkedIn = connections.some((c) => c.platform === "linkedin");

  const postText = (post: Post) => {
    if (!post.content_by_platform) return "";
    const platforms = post.platforms ?? [];
    for (const p of platforms) {
      const text = post.content_by_platform[p];
      if (text) return text;
    }
    return Object.values(post.content_by_platform)[0] ?? "";
  };

  const primaryPlatform = (post: Post) => (post.platforms ?? [])[0] ?? "linkedin";

  const queuePosts = posts.filter(p => p.status === "pending_approval" || p.status === "draft" || p.status === "scheduled");
  const historyPosts = posts.filter(p => p.status === "published");
  const analyticsMap = new Map(analytics.map(a => [a.post_id, a]));

  const filteredQueue = queueFilter === "all"
    ? queuePosts
    : queuePosts.filter(p => p.status === queueFilter);

  const pendingCount = queuePosts.filter(p => p.status === "pending_approval").length;

  if (loading) {
    return (
      <div style={{ display: "flex", height: "calc(100vh - 48px)", overflow: "hidden", background: C.paper }}>
        <div style={{ width: 300, background: C.white, borderRight: `1.5px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <span style={{ fontFamily: "'DM Sans',sans-serif", color: C.muted, fontSize: 14 }}>Loading…</span>
        </div>
        <div style={{ flex: 1 }} />
      </div>
    );
  }

  return (
    <div style={{ display: "flex", height: "calc(100vh - 48px)", overflow: "hidden" }}>

      {/* ── Left panel ── */}
      <div style={{ width: 300, background: C.white, borderRight: `1.5px solid ${C.border}`, display: "flex", flexDirection: "column", flexShrink: 0 }}>

        {/* Header */}
        <div style={{ padding: "24px 20px 0" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <h1 style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 20, fontWeight: 700, color: C.ink, margin: 0 }}>
              Social
            </h1>
            <button
              onClick={() => navigate("/app/content")}
              style={{ background: C.coral, color: "#fff", border: "none", borderRadius: 8, padding: "6px 14px", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 700, fontSize: 12, cursor: "pointer" }}
            >
              + Create
            </button>
          </div>
          <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted, marginBottom: 16 }}>
            Review, approve &amp; track your posts.
          </p>

          {/* Tabs: Queue / History / Reports */}
          <div style={{ display: "flex", gap: 0, borderBottom: `1.5px solid ${C.border}`, marginBottom: 0 }}>
            {(["queue", "history", "reports"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => { setPanelTab(tab); setSelectedPost(null); }}
                style={{
                  flex: 1, padding: "10px 0", border: "none", background: "transparent",
                  fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 700,
                  cursor: "pointer",
                  color: panelTab === tab ? C.navy : C.muted,
                  borderBottom: panelTab === tab ? `2px solid ${C.coral}` : "2px solid transparent",
                  marginBottom: -1.5, position: "relative" as const,
                }}
              >
                {tab === "queue" ? "Queue" : tab === "history" ? "History" : "Reports"}
                {tab === "queue" && pendingCount > 0 && (
                  <span style={{ position: "absolute" as const, top: 6, right: 6, width: 16, height: 16, borderRadius: "50%", background: C.coral, color: "#fff", fontSize: 9, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    {pendingCount}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Tab content */}
        <div style={{ flex: 1, overflowY: "auto" }}>

          {/* ── QUEUE TAB ── */}
          {panelTab === "queue" && (
            <div>
              {queuePosts.length > 0 && (
                <div style={{ padding: "10px 12px 0", display: "flex", gap: 6, flexWrap: "wrap" as const }}>
                  {([
                    { key: "all", label: "All", count: queuePosts.length },
                    { key: "pending_approval", label: "Needs approval", count: queuePosts.filter(p => p.status === "pending_approval").length },
                    { key: "scheduled", label: "Scheduled", count: queuePosts.filter(p => p.status === "scheduled").length },
                  ] as const).map(({ key, label, count }) => {
                    if (key !== "all" && count === 0) return null;
                    return (
                      <button key={key} onClick={() => setQueueFilter(key)} style={{
                        padding: "4px 10px", borderRadius: 20,
                        border: `1.5px solid ${queueFilter === key ? C.coral : C.border}`,
                        background: queueFilter === key ? C.coral : C.white,
                        color: queueFilter === key ? "#fff" : C.muted,
                        fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 600, cursor: "pointer",
                      }}>
                        {label} ({count})
                      </button>
                    );
                  })}
                </div>
              )}
              <div style={{ padding: "8px 0" }}>
                {filteredQueue.length === 0 ? (
                  <div style={{ padding: "28px 20px", display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center" as const }}>
                    <div style={{ fontSize: 28 }}>✍️</div>
                    <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 14, fontWeight: 600, color: C.ink }}>No posts in queue</div>
                    <div style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, lineHeight: 1.5 }}>
                      Write in Content → save to queue → it appears here for one-click publishing.
                    </div>
                    <button onClick={() => navigate("/app/content")} style={{ ...btnPrimary, fontSize: 13, padding: "9px 18px", marginTop: 4 }}>
                      Write a post
                    </button>
                    <button onClick={() => navigate("/app/calendar")} style={{ background: "transparent", color: C.navy, border: `1.5px solid ${C.border}`, borderRadius: 8, padding: "8px 18px", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 600, fontSize: 12, cursor: "pointer" }}>
                      Campaign calendar
                    </button>
                  </div>
                ) : filteredQueue.map((post) => (
                  <div
                    key={post.id}
                    onClick={() => setSelectedPost(post)}
                    style={{
                      padding: "12px 20px", cursor: "pointer",
                      borderBottom: `1px solid ${C.border}`,
                      background: selectedPost?.id === post.id ? C.paper : C.white,
                      borderLeft: selectedPost?.id === post.id ? `3px solid ${C.coral}` : "3px solid transparent",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                      <span style={{ fontSize: 15 }}>{platformEmoji(primaryPlatform(post))}</span>
                      <StatusPill status={post.status} />
                      {post.scheduled_at && (
                        <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: C.muted, marginLeft: "auto" }}>
                          {new Date(post.scheduled_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                        </span>
                      )}
                    </div>
                    <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink, margin: 0, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" as const }}>
                      {postText(post).slice(0, 100) || "Untitled post"}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── HISTORY TAB ── */}
          {panelTab === "history" && (
            <div style={{ padding: "8px 0" }}>
              {historyPosts.length === 0 ? (
                <div style={{ padding: "28px 20px", display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center" as const }}>
                  <div style={{ fontSize: 28 }}>📊</div>
                  <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 14, fontWeight: 600, color: C.ink }}>No published posts yet</div>
                  <div style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, lineHeight: 1.5 }}>
                    Posts you publish will appear here with their performance data.
                  </div>
                </div>
              ) : historyPosts.map((post) => {
                const a = analyticsMap.get(post.id);
                return (
                  <div
                    key={post.id}
                    onClick={() => setSelectedPost(post)}
                    style={{
                      padding: "12px 20px", cursor: "pointer",
                      borderBottom: `1px solid ${C.border}`,
                      background: selectedPost?.id === post.id ? C.paper : C.white,
                      borderLeft: selectedPost?.id === post.id ? `3px solid ${C.coral}` : "3px solid transparent",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                      <span style={{ fontSize: 15 }}>{platformEmoji(primaryPlatform(post))}</span>
                      <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: C.muted }}>
                        {post.published_at ? new Date(post.published_at).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "Published"}
                      </span>
                    </div>
                    <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink, margin: "0 0 8px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" as const }}>
                      {postText(post).slice(0, 100) || "Untitled post"}
                    </p>
                    {/* Inline metrics */}
                    <div style={{ display: "flex", gap: 12 }}>
                      <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: C.muted, display: "flex", alignItems: "center", gap: 3 }}>
                        <Eye size={11} /> {a?.impressions?.toLocaleString() ?? "—"}
                      </span>
                      <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: C.muted, display: "flex", alignItems: "center", gap: 3 }}>
                        <Heart size={11} /> {a?.likes?.toLocaleString() ?? "—"}
                      </span>
                      <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: C.muted, display: "flex", alignItems: "center", gap: 3 }}>
                        <TrendingUp size={11} /> {a?.engagement_rate != null ? `${a.engagement_rate.toFixed(1)}%` : "—"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Reports: just a pointer — full content renders right */}
          {panelTab === "reports" && (
            <div style={{ padding: "16px 20px" }}>
              <div style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.muted }}>
                Full performance report →
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Reports: full width ── */}
      {panelTab === "reports" && (
        <div style={{ flex: 1, background: C.paper, overflowY: "auto" }}>
          <ReportsTab
            userId={user?.id ?? null}
            brandId={brandId ?? null}
            onSwitchTab={(t) => { if (t === "create") setPanelTab("queue"); }}
            onRepurposePost={() => setPanelTab("queue")}
          />
        </div>
      )}

      {/* ── Right panel ── */}
      {panelTab !== "reports" && (
        <div style={{ flex: 1, background: C.paper, padding: 40, overflowY: "auto" }}>

          {/* LinkedIn not connected */}
          {!hasLinkedIn && (
            <div style={{ background: C.navy, borderRadius: 12, padding: "14px 20px", marginBottom: 24, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: "#fff" }}>
                Connect LinkedIn in Settings to publish posts.
              </span>
              <button onClick={() => navigate("/app/settings")} style={{ ...btnSm, background: "transparent", border: "1.5px solid rgba(255,255,255,0.3)", color: "#fff" }}>
                Go to Settings
              </button>
            </div>
          )}

          {/* Nothing selected */}
          {!selectedPost ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "60%", gap: 16, textAlign: "center" as const }}>
              {panelTab === "queue" && queuePosts.length === 0 ? (
                <>
                  <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 17, fontWeight: 700, color: C.ink }}>Ready to publish?</div>
                  <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, maxWidth: 340, lineHeight: 1.6, margin: 0 }}>
                    Generate content in <strong>Content</strong>, save it to queue — then approve and publish here with one click.
                  </p>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" as const, justifyContent: "center" }}>
                    <button onClick={() => navigate("/app/content")} style={btnPrimary}>Write a post</button>
                    <button onClick={() => navigate("/app/calendar")} style={{ ...btnPrimary, background: C.navy }}>Campaign calendar</button>
                  </div>
                </>
              ) : panelTab === "history" && historyPosts.length === 0 ? (
                <>
                  <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 17, fontWeight: 700, color: C.ink }}>No history yet</div>
                  <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.muted, maxWidth: 300, lineHeight: 1.6, margin: 0 }}>
                    Published posts appear here with impressions, likes, and engagement.
                  </p>
                </>
              ) : (
                <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 15, color: C.muted }}>
                  Select a post to review
                </p>
              )}
            </div>
          ) : (
            <div style={{ maxWidth: 600 }}>

              {/* Post preview card */}
              <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 16, padding: 24, marginBottom: 20 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
                  <div style={{ width: 42, height: 42, borderRadius: "50%", background: C.navy, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 16, fontWeight: 700, color: "#fff" }}>M</span>
                  </div>
                  <div>
                    <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 14, fontWeight: 700, color: C.ink }}>MOXIEMO</div>
                    <div style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted }}>
                      {platformLabel(primaryPlatform(selectedPost))}
                      {selectedPost.scheduled_at && ` · ${new Date(selectedPost.scheduled_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`}
                      {selectedPost.status === "published" && selectedPost.published_at && ` · Published ${new Date(selectedPost.published_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`}
                    </div>
                  </div>
                  <div style={{ marginLeft: "auto" }}>
                    <StatusPill status={selectedPost.status} />
                  </div>
                </div>
                <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: C.ink, lineHeight: 1.75, margin: 0, whiteSpace: "pre-wrap" }}>
                  {postText(selectedPost) || "No content yet."}
                </p>
              </div>

              {/* Analytics for published posts */}
              {selectedPost.status === "published" && (() => {
                const a = analyticsMap.get(selectedPost.id);
                return (
                  <div style={{ background: C.white, border: `1.5px solid ${C.border}`, borderRadius: 12, padding: "16px 20px", marginBottom: 20 }}>
                    <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 14 }}>
                      Performance
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
                      {[
                        { label: "Impressions", value: a?.impressions?.toLocaleString() ?? "—", icon: Eye },
                        { label: "Likes", value: a?.likes?.toLocaleString() ?? "—", icon: Heart },
                        { label: "Engagement", value: a?.engagement_rate != null ? `${a.engagement_rate.toFixed(1)}%` : "—", icon: TrendingUp },
                      ].map(({ label, value, icon: Icon }) => (
                        <div key={label} style={{ background: C.warmPaper, borderRadius: 10, padding: "12px 14px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 6 }}>
                            <Icon size={12} color={C.muted} />
                            <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 10, fontWeight: 700, letterSpacing: "0.07em", color: C.muted, textTransform: "uppercase" as const }}>{label}</span>
                          </div>
                          <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 20, fontWeight: 700, color: C.ink }}>{value}</div>
                        </div>
                      ))}
                    </div>
                    {!analyticsMap.has(selectedPost.id) && (
                      <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: C.muted, margin: "12px 0 0" }}>
                        Analytics sync automatically. Visit <button onClick={() => navigate("/app/analytics")} style={{ background: "none", border: "none", color: C.coral, cursor: "pointer", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 600, fontSize: 12, padding: 0 }}>Analytics</button> to refresh.
                      </p>
                    )}
                  </div>
                );
              })()}

              {/* MOXIE note */}
              {(selectedPost as any).moxie_note && (
                <div style={{ background: C.warmPaper, border: `1.5px solid ${C.border}`, borderRadius: 12, padding: "14px 18px", marginBottom: 20 }}>
                  <div style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" as const, color: C.muted, marginBottom: 6 }}>
                    MOXIE note
                  </div>
                  <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: C.ink, lineHeight: 1.6, margin: 0 }}>
                    {(selectedPost as any).moxie_note}
                  </p>
                </div>
              )}

              {/* Actions */}
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" as const }}>
                {selectedPost.status === "pending_approval" && (
                  <button onClick={handleApprove} disabled={approving} style={btnPrimary}>
                    <Check size={14} style={{ display: "inline", marginRight: 6 }} />
                    {approving ? "Publishing…" : "Publish Now"}
                  </button>
                )}
                {selectedPost.status === "scheduled" && (
                  <div style={{ padding: "10px 18px", borderRadius: 10, background: "#EFF6FF", border: "1.5px solid #BFDBFE", fontFamily: "'DM Sans Variable',sans-serif", fontSize: 14, fontWeight: 600, color: "#2563EB" }}>
                    Scheduled · {selectedPost.scheduled_at ? new Date(selectedPost.scheduled_at).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""}
                  </div>
                )}
                <button
                  onClick={() => {
                    const text = postText(selectedPost);
                    const platform = primaryPlatform(selectedPost);
                    const params = new URLSearchParams();
                    if (text) params.set("rewrite_body", encodeURIComponent(text.slice(0, 500)));
                    if (platform) params.set("platform", platform);
                    if ((selectedPost as any).topic) params.set("topic", (selectedPost as any).topic);
                    navigate(`/app/content?${params.toString()}`);
                  }}
                  style={{ background: "transparent", color: C.navy, border: `1.5px solid ${C.taupe}`, borderRadius: 10, padding: "12px 24px", fontFamily: "'DM Sans Variable',sans-serif", fontWeight: 600, fontSize: 14, cursor: "pointer" }}
                >
                  Rewrite in Content
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
