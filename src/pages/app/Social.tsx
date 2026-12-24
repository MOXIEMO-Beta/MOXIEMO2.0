import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Eye, Heart, TrendingUp } from "lucide-react";
import QueueTab from "@/components/social/QueueTab";
import ReportsTab from "@/components/social/ReportsTab";

type PanelTab = "queue" | "history" | "reports";

type Connection = {
  id: string;
  platform: string;
  profile_name: string | null;
  connection_type: string | null;
  expires_at: string | null;
};

type HistoryPost = {
  id: string;
  platforms: string[] | null;
  content_by_platform: Record<string, string> | null;
  published_at: string | null;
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

function postText(post: HistoryPost): string {
  if (!post.content_by_platform) return "";
  const platforms = post.platforms ?? [];
  for (const p of platforms) {
    const text = post.content_by_platform[p];
    if (text) return text;
  }
  return Object.values(post.content_by_platform)[0] ?? "";
}

function primaryPlatform(post: HistoryPost): string {
  return (post.platforms ?? [])[0] ?? "linkedin";
}

export default function Social() {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const navigate = useNavigate();

  const [panelTab, setPanelTab] = useState<PanelTab>("queue");
  const [composeKey, setComposeKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [historyPosts, setHistoryPosts] = useState<HistoryPost[]>([]);
  const [analytics, setAnalytics] = useState<Analytics[]>([]);
  const [pendingCount, setPendingCount] = useState(0);

  const loadConnections = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from("social_connections")
      .select("id,platform,profile_name,connection_type,expires_at")
      .eq("user_id", user.id);
    setConnections((data ?? []) as Connection[]);
  }, [user]);

  const loadHistory = useCallback(async () => {
    if (!user) return;
    const baseQ = supabase
      .from("social_posts")
      .select("id,platforms,content_by_platform,published_at");
    const q = brandId ? baseQ.eq("brand_id", brandId) : baseQ.eq("user_id", user.id);

    const analyticsQ = brandId
      ? supabase
          .from("social_analytics")
          .select("post_id,impressions,likes,comments,engagement_rate")
          .eq("brand_id", brandId)
      : supabase
          .from("social_analytics")
          .select("post_id,impressions,likes,comments,engagement_rate")
          .eq("user_id", user.id);

    const [{ data: posts }, { data: analyticsData }] = await Promise.all([
      q.eq("status", "published").order("published_at", { ascending: false }).limit(50),
      analyticsQ.limit(200),
    ]);

    setHistoryPosts((posts ?? []) as HistoryPost[]);
    setAnalytics((analyticsData ?? []) as Analytics[]);
  }, [user, brandId]);

  const loadPendingCount = useCallback(async () => {
    if (!user) return;
    const baseQ = supabase
      .from("social_posts")
      .select("id", { count: "exact", head: true });
    const q = brandId ? baseQ.eq("brand_id", brandId) : baseQ.eq("user_id", user.id);
    const { count } = await q.eq("status", "pending_approval");
    setPendingCount(count ?? 0);
  }, [user, brandId]);

  useEffect(() => {
    if (!user) return;
    setConnections([]);
    setHistoryPosts([]);
    setAnalytics([]);
    setPendingCount(0);
    setLoading(true);
    let cancelled = false;
    Promise.all([loadConnections(), loadPendingCount()]).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [user, loadConnections, loadPendingCount]);

  // Realtime: refresh pending badge when any social_post changes status
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel("social_posts_status")
      .on("postgres_changes", { event: "*", schema: "public", table: "social_posts", filter: `user_id=eq.${user.id}` },
        () => { void loadPendingCount(); }
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user, loadPendingCount]);

  // Load history + sync analytics when that tab is active
  useEffect(() => {
    if (panelTab === "history" && user) {
      loadHistory();
      // Trigger analytics sync in background so metrics populate without user going to Analytics page
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (!session?.access_token) return;
        supabase.functions.invoke("fetch-social-analytics", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          body: { days: 30 },
        }).then(() => loadHistory()); // reload after sync lands
      });
    }
  }, [panelTab, user, loadHistory]);

  const hasLinkedIn = connections.some((c) => c.platform === "linkedin");
  const analyticsMap = new Map(analytics.map((a) => [a.post_id, a]));

  if (loading) {
    return (
      <div className="px-4 sm:px-6 lg:px-10 py-8 max-w-7xl mx-auto">
        <p style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: "#6B6B6B" }}>
          Loading…
        </p>
      </div>
    );
  }

  return (
    <div className="px-4 sm:px-6 lg:px-10 py-8 max-w-7xl mx-auto">

      {/* Page header */}
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 700, color: "#0E0F10", letterSpacing: "-0.3px", marginBottom: 6 }}>
            Social
          </h1>
          <p style={{ fontSize: 14, color: "#6B6860" }}>
            Review, approve &amp; publish your posts.
          </p>
        </div>
        <button
          onClick={() => { setPanelTab("queue"); setComposeKey((k) => k + 1); }}
          className="shrink-0 inline-flex items-center gap-1 text-white transition-colors"
          style={{ background: "#FF6B5C", borderRadius: 8, padding: "10px 18px", fontSize: 13, fontWeight: 600 }}
        >
          + Add post
        </button>
      </div>

      {/* LinkedIn not-connected banner */}
      {!hasLinkedIn && (
        <div
          style={{
            background: "#14243D", borderRadius: 12, padding: "14px 20px",
            marginBottom: 20, display: "flex", alignItems: "center", justifyContent: "space-between",
          }}
        >
          <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, color: "#fff" }}>
            Connect LinkedIn in Settings to publish posts.
          </span>
          <button
            onClick={() => navigate("/app/settings")}
            style={{
              height: 32, padding: "0 14px", borderRadius: 8,
              border: "1.5px solid rgba(255,255,255,0.3)", background: "transparent",
              fontFamily: "'DM Sans Variable',sans-serif", fontSize: 12, fontWeight: 600,
              cursor: "pointer", color: "#fff",
            }}
          >
            Go to Settings
          </button>
        </div>
      )}

      {/* Tab nav — Calendar.tsx style */}
      <div className="border-b border-border mb-6">
        <div className="flex gap-1">
          {(["queue", "history", "reports"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setPanelTab(t)}
              className={cn(
                "px-4 py-2.5 text-sm font-medium transition-colors relative",
                panelTab === t ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t === "queue" ? "Queue" : t === "history" ? "History" : "Reports"}
              {t === "queue" && pendingCount > 0 && (
                <span
                  style={{
                    position: "absolute", top: 6, right: 2, width: 16, height: 16,
                    borderRadius: "50%", background: "#FF6B5C", color: "#fff",
                    fontSize: 9, fontWeight: 700, display: "flex",
                    alignItems: "center", justifyContent: "center",
                  }}
                >
                  {pendingCount > 99 ? "99+" : pendingCount}
                </span>
              )}
              {panelTab === t && (
                <span className="absolute left-0 right-0 -bottom-px h-0.5 bg-accent" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Queue tab — delegate entirely to QueueTab */}
      {panelTab === "queue" && (
        <QueueTab
          key={composeKey}
          userId={user?.id ?? null}
          onChangeTab={(t) => setPanelTab(t as PanelTab)}
          defaultComposeOpen={composeKey > 0}
        />
      )}

      {/* History tab — read-only cards with inline analytics */}
      {panelTab === "history" && (
        <div>
          {historyPosts.length === 0 ? (
            <div
              style={{
                display: "flex", flexDirection: "column", alignItems: "center",
                gap: 12, textAlign: "center", padding: "60px 20px",
              }}
            >
              <div style={{ fontSize: 32 }}>📊</div>
              <div
                style={{
                  fontFamily: "'DM Sans Variable',sans-serif", fontSize: 16,
                  fontWeight: 700, color: "#15171C",
                }}
              >
                No published posts yet
              </div>
              <p
                style={{
                  fontFamily: "'DM Sans',sans-serif", fontSize: 14,
                  color: "#6B6B6B", lineHeight: 1.6, maxWidth: 320, margin: 0,
                }}
              >
                Posts you publish will appear here with their performance data.
              </p>
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(min(300px, 100%), 1fr))",
                gap: 16,
              }}
            >
              {historyPosts.map((post) => {
                const a = analyticsMap.get(post.id);
                const platform = primaryPlatform(post);
                const text = postText(post);
                const publishedDate = post.published_at
                  ? new Date(post.published_at).toLocaleDateString(undefined, {
                      month: "short", day: "numeric", year: "numeric",
                    })
                  : "Published";

                return (
                  <div
                    key={post.id}
                    style={{
                      background: "#FFFFFF",
                      border: "1.5px solid #E8E4DD",
                      borderRadius: 14,
                      padding: "18px 20px",
                    }}
                  >
                    {/* Platform + date header */}
                    <div
                      style={{
                        display: "flex", alignItems: "center", gap: 8, marginBottom: 10,
                      }}
                    >
                      <span style={{ fontSize: 16 }}>{platformEmoji(platform)}</span>
                      <span
                        style={{
                          fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: "#6B6B6B",
                        }}
                      >
                        {publishedDate}
                      </span>
                    </div>

                    {/* Post preview */}
                    <p
                      style={{
                        fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: "#15171C",
                        lineHeight: 1.6, margin: "0 0 14px",
                        overflow: "hidden", display: "-webkit-box",
                        WebkitLineClamp: 3, WebkitBoxOrient: "vertical" as const,
                      }}
                    >
                      {text || "Untitled post"}
                    </p>

                    {/* Inline metrics */}
                    <div style={{ display: "flex", gap: 16, borderTop: "1px solid #E8E4DD", paddingTop: 12 }}>
                      <span
                        style={{
                          fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: "#6B6B6B",
                          display: "flex", alignItems: "center", gap: 4,
                        }}
                      >
                        <Eye size={12} />
                        {a?.impressions?.toLocaleString() ?? "—"}
                      </span>
                      <span
                        style={{
                          fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: "#6B6B6B",
                          display: "flex", alignItems: "center", gap: 4,
                        }}
                      >
                        <Heart size={12} />
                        {a?.likes?.toLocaleString() ?? "—"}
                      </span>
                      <span
                        style={{
                          fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: "#6B6B6B",
                          display: "flex", alignItems: "center", gap: 4,
                        }}
                      >
                        <TrendingUp size={12} />
                        {a?.engagement_rate != null
                          ? `${a.engagement_rate.toFixed(1)}%`
                          : "—"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Reports tab */}
      {panelTab === "reports" && (
        <ReportsTab
          userId={user?.id ?? null}
          brandId={brandId ?? null}
          onSwitchTab={(t) => { if (t === "create") setPanelTab("queue"); }}
          onRepurposePost={() => setPanelTab("queue")}
        />
      )}
    </div>
  );
}
