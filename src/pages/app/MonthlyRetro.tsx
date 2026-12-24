import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, Copy, Check, ArrowRight, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const C = {
  coral: "#FF6B5C",
  navy: "#14243D",
  paper: "#F7F5F1",
  warmPaper: "#F4F2ED",
  white: "#FFFFFF",
  ink: "#15171C",
  muted: "#6B6B6B",
  sage: "#5F744C",
  border: "#E8E4DD",
};

type PostRow = {
  id: string;
  platforms: string[] | null;
  content_by_platform: Record<string, string> | null;
  pillar: string | null;
  status: string;
  scheduled_at: string | null;
  published_at: string | null;
  topic: string | null;
  created_at: string;
};

type ContentRow = {
  id: string;
  platform: string | null;
  body: string | null;
  status: string;
  scheduled_for: string | null;
  published_at: string | null;
  topic: string | null;
  created_at: string;
};

type AnalyticRow = {
  post_id: string | null;
  platform: string | null;
  impressions: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  engagement_rate: number | null;
  fetched_at: string;
};

type EmailRow = {
  id: string;
  subject: string | null;
  sent_at: string | null;
  recipient_count: number | null;
};

type LearningRow = {
  id: string;
  read_day: number;
  summary: string;
  evidence_strength: string;
  what_changed: string | null;
  created_at: string;
};

type TestReadRow = {
  id: string;
  read_day: number;
  read_at: string;
};

type StrategyRow = {
  content_pillars: unknown;
  primary_channel: string | null;
  business_goal: string | null;
  success_definition: string | null;
};

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
}

function endOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
}

function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1, 0, 0, 0, 0);
}

function inRange(iso: string | null | undefined, start: Date, end: Date): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= start.getTime() && t <= end.getTime();
}

function monthLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function extractPillars(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((p) => (typeof p === "string" ? p.trim() : String(p?.name ?? p?.title ?? "").trim()))
    .filter(Boolean);
}

function postSnippet(post: PostRow, max = 90): string {
  if (post.topic && post.topic.trim()) return post.topic.trim();
  const cbp = post.content_by_platform ?? {};
  const text = String(Object.values(cbp).find((v) => typeof v === "string" && v.trim()) ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "Untitled post";
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function formatDelta(current: number, previous: number, suffix = ""): string | null {
  if (previous === 0 && current === 0) return null;
  if (previous === 0) return "New this month";
  const diff = current - previous;
  const sign = diff > 0 ? "+" : "";
  return `${sign}${Number.isInteger(diff) ? diff : diff.toFixed(1)}${suffix} vs last month`;
}

function cardStyle(): React.CSSProperties {
  return {
    background: C.white,
    border: `1.5px solid ${C.border}`,
    borderRadius: 16,
    padding: 24,
  };
}

function labelStyle(): React.CSSProperties {
  return {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: C.muted,
  };
}

export default function MonthlyRetro() {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const navigate = useNavigate();

  const currentMonthStart = useMemo(() => startOfMonth(new Date()), []);
  const [selectedMonth, setSelectedMonth] = useState<Date>(() => startOfMonth(new Date()));
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const [socialPosts, setSocialPosts] = useState<PostRow[]>([]);
  const [contentItems, setContentItems] = useState<ContentRow[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticRow[]>([]);
  const [emails, setEmails] = useState<EmailRow[]>([]);
  const [learnings, setLearnings] = useState<LearningRow[]>([]);
  const [testReads, setTestReads] = useState<TestReadRow[]>([]);
  const [strategy, setStrategy] = useState<StrategyRow | null>(null);

  const canGoNext = selectedMonth.getTime() < currentMonthStart.getTime();

  const loadData = useCallback(async (signal: { cancelled: boolean }) => {
    if (!user) return;
    setLoading(true);
    try {
      const scope = <T,>(q: T): T =>
        (brandId ? (q as any).eq("brand_id", brandId) : (q as any).eq("user_id", user.id)) as T;

      const [postsRes, itemsRes, analyticsRes, emailRes, learnRes, readsRes, stratRes] =
        await Promise.all([
          scope(
            supabase
              .from("social_posts")
              .select("id,platforms,content_by_platform,pillar,status,scheduled_at,published_at,topic,created_at"),
          ).order("created_at", { ascending: false }).limit(1000),
          scope(
            supabase
              .from("content_items")
              .select("id,platform,body,status,scheduled_for,published_at,topic,created_at"),
          ).order("created_at", { ascending: false }).limit(1000),
          scope(
            supabase
              .from("social_analytics")
              .select("post_id,platform,impressions,likes,comments,shares,engagement_rate,fetched_at"),
          ).order("fetched_at", { ascending: false }).limit(2000),
          scope(
            supabase
              .from("email_sends")
              .select("id,subject,sent_at,recipient_count"),
          ).order("sent_at", { ascending: false }).limit(500),
          scope(
            (supabase as any)
              .from("learning_records")
              .select("id,read_day,summary,evidence_strength,what_changed,created_at"),
          ).order("created_at", { ascending: false }).limit(200),
          scope(
            (supabase as any)
              .from("test_reads")
              .select("id,read_day,read_at"),
          ).order("read_at", { ascending: false }).limit(500),
          scope(
            supabase
              .from("strategies")
              .select("content_pillars,primary_channel,business_goal,success_definition"),
          ).maybeSingle(),
        ]);

      if (signal.cancelled) return;
      setSocialPosts((postsRes.data ?? []) as PostRow[]);
      setContentItems((itemsRes.data ?? []) as ContentRow[]);
      setAnalytics((analyticsRes.data ?? []) as AnalyticRow[]);
      setEmails((emailRes.data ?? []) as EmailRow[]);
      setLearnings((learnRes.data ?? []) as LearningRow[]);
      setTestReads((readsRes.data ?? []) as TestReadRow[]);
      setStrategy((stratRes.data ?? null) as StrategyRow | null);
    } catch (e: any) {
      if (!signal.cancelled) toast.error("Could not load monthly retro", { description: e?.message });
    } finally {
      if (!signal.cancelled) setLoading(false);
    }
  }, [user, brandId]);

  useEffect(() => {
    setSocialPosts([]); setContentItems([]); setAnalytics([]); setEmails([]);
    setLearnings([]); setTestReads([]); setStrategy(null);
    const signal = { cancelled: false };
    void loadData(signal);
    return () => { signal.cancelled = true; };
  }, [loadData]);

  const retro = useMemo(() => {
    const start = startOfMonth(selectedMonth);
    const end = endOfMonth(selectedMonth);
    const prevStart = startOfMonth(addMonths(selectedMonth, -1));
    const prevEnd = endOfMonth(addMonths(selectedMonth, -1));

    // Latest analytics row per post_id
    const latestAnalytic = new Map<string, AnalyticRow>();
    for (const a of analytics) {
      if (a.post_id && !latestAnalytic.has(a.post_id)) latestAnalytic.set(a.post_id, a);
    }

    const publishedPosts = socialPosts.filter(
      (p) => p.status === "published" && inRange(p.published_at ?? p.created_at, start, end),
    );
    const prevPublishedPosts = socialPosts.filter(
      (p) => p.status === "published" && inRange(p.published_at ?? p.created_at, prevStart, prevEnd),
    );

    const publishedContent = contentItems.filter(
      (c) => c.status === "published" && inRange(c.published_at ?? c.created_at, start, end),
    );

    const plannedThisMonth = socialPosts.filter((p) =>
      inRange(p.scheduled_at ?? p.published_at ?? p.created_at, start, end),
    );
    const completionRate =
      plannedThisMonth.length > 0
        ? Math.round((publishedPosts.length / plannedThisMonth.length) * 100)
        : 0;

    const sumImpressions = (list: PostRow[]) =>
      list.reduce((acc, p) => acc + (latestAnalytic.get(p.id)?.impressions ?? 0), 0);
    const avgEngagement = (list: PostRow[]) => {
      const vals = list
        .map((p) => latestAnalytic.get(p.id)?.engagement_rate)
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      if (vals.length === 0) return 0;
      return vals.reduce((a, b) => a + b, 0) / vals.length;
    };

    const totalImpressions = sumImpressions(publishedPosts);
    const prevImpressions = sumImpressions(prevPublishedPosts);
    const engagementRate = avgEngagement(publishedPosts);
    const prevEngagementRate = avgEngagement(prevPublishedPosts);

    const monthEmails = emails.filter((e) => inRange(e.sent_at, start, end));
    const emailRecipients = monthEmails.reduce((acc, e) => acc + (e.recipient_count ?? 0), 0);

    const monthReads = testReads.filter((r) => inRange(r.read_at, start, end));
    const monthLearnings = learnings.filter((l) => inRange(l.created_at, start, end));

    // Top posts ranked by engagement_rate then impressions
    const topPosts = [...publishedPosts]
      .map((p) => ({ post: p, metric: latestAnalytic.get(p.id) ?? null }))
      .sort((a, b) => {
        const erDiff = (b.metric?.engagement_rate ?? -1) - (a.metric?.engagement_rate ?? -1);
        if (erDiff !== 0) return erDiff;
        return (b.metric?.impressions ?? 0) - (a.metric?.impressions ?? 0);
      })
      .slice(0, 5);

    // Pillar coverage
    const strategyPillars = extractPillars(strategy?.content_pillars);
    const pillarCounts = new Map<string, number>();
    for (const name of strategyPillars) pillarCounts.set(name, 0);
    for (const p of publishedPosts) {
      const key = p.pillar?.trim();
      if (!key) continue;
      pillarCounts.set(key, (pillarCounts.get(key) ?? 0) + 1);
    }
    const pillarMix = Array.from(pillarCounts.entries()).map(([name, count]) => ({ name, count }));
    const missedPillars = pillarMix.filter((p) => p.count === 0).map((p) => p.name);
    const topPillar = [...pillarMix].sort((a, b) => b.count - a.count)[0];

    // Keep / Stop / Start derived from actual data
    const keep: string[] = [];
    const startItems: Array<{ text: string; pillar?: string; route?: string }> = [];
    const stop: string[] = [];

    if (topPosts[0]) {
      const plat = (topPosts[0].post.platforms?.[0] ?? "social").toLowerCase();
      keep.push(
        `Double down on ${plat} posts like "${postSnippet(topPosts[0].post, 52)}"` +
          (topPosts[0].metric?.engagement_rate != null
            ? ` (${topPosts[0].metric.engagement_rate.toFixed(2)}% engagement).`
            : "."),
      );
    }
    if (topPillar && topPillar.count > 0) {
      keep.push(`Keep the momentum on "${topPillar.name}" (${topPillar.count} published post${topPillar.count === 1 ? "" : "s"}).`);
    }
    if (monthEmails.length > 0) {
      keep.push(`Keep shipping email updates (${monthEmails.length} sent to ${emailRecipients} recipients).`);
    }

    if (missedPillars.length > 0) {
      startItems.push({
        text: `Cover "${missedPillars[0]}" next month — it had 0 published posts.`,
        pillar: missedPillars[0],
        route: `/app/content?platform=linkedin&prompt=${encodeURIComponent(`Write a post for the "${missedPillars[0]}" content pillar`)}`,
      });
    }
    if (monthEmails.length === 0) {
      startItems.push({
        text: "Send at least 1 newsletter next month to keep owned-audience momentum.",
        route: "/app/email",
      });
    }
    if (monthLearnings[0]?.what_changed) {
      startItems.push({ text: monthLearnings[0].what_changed });
    }

    if (plannedThisMonth.length > publishedPosts.length && completionRate < 70) {
      stop.push(
        `Stop over-scheduling — only ${completionRate}% of planned posts went live (${publishedPosts.length}/${plannedThisMonth.length}). Tighten next month's cadence.`,
      );
    }
    if (publishedPosts.length > 0 && monthReads.length === 0) {
      stop.push("Stop publishing without closing the loop — run Day-7 / Day-14 test reads from Analytics.");
    }

    return {
      publishedCount: publishedPosts.length,
      prevPublishedCount: prevPublishedPosts.length,
      publishedContentCount: publishedContent.length,
      plannedCount: plannedThisMonth.length,
      completionRate,
      totalImpressions,
      prevImpressions,
      engagementRate,
      prevEngagementRate,
      monthEmailsCount: monthEmails.length,
      emailRecipients,
      monthReadsCount: monthReads.length,
      monthLearnings,
      topPosts,
      pillarMix,
      missedPillars,
      keep,
      startItems,
      stop,
    };
  }, [selectedMonth, socialPosts, contentItems, analytics, emails, learnings, testReads, strategy]);

  const markdownSummary = useMemo(() => {
    const lines = [
      `# Monthly Retro — ${monthLabel(selectedMonth)}`,
      "",
      `- Posts published: ${retro.publishedCount} (${retro.completionRate}% of ${retro.plannedCount} planned)`,
      `- Total impressions: ${retro.totalImpressions.toLocaleString()}`,
      `- Avg engagement rate: ${retro.engagementRate.toFixed(2)}%`,
      `- Emails sent: ${retro.monthEmailsCount} (${retro.emailRecipients} recipients)`,
      `- Test reads completed: ${retro.monthReadsCount}`,
      "",
    ];
    if (retro.topPosts.length > 0) {
      lines.push("## Top Posts");
      for (const { post, metric } of retro.topPosts.slice(0, 3)) {
        lines.push(
          `- ${postSnippet(post, 72)} (${metric?.impressions ?? 0} impr, ${(metric?.engagement_rate ?? 0).toFixed(2)}% eng)`,
        );
      }
      lines.push("");
    }
    if (retro.monthLearnings.length > 0) {
      lines.push("## What We Learned");
      for (const l of retro.monthLearnings) {
        lines.push(`- Day ${l.read_day}: ${l.summary}`);
      }
      lines.push("");
    }
    if (retro.keep.length) {
      lines.push("## Keep", ...retro.keep.map((x) => `- ${x}`), "");
    }
    if (retro.startItems.length) {
      lines.push("## Start", ...retro.startItems.map((x) => `- ${x.text}`), "");
    }
    if (retro.stop.length) {
      lines.push("## Stop", ...retro.stop.map((x) => `- ${x}`), "");
    }
    return lines.join("\n");
  }, [selectedMonth, retro]);

  async function copyRetro() {
    try {
      await navigator.clipboard.writeText(markdownSummary);
      setCopied(true);
      toast.success("Monthly retro copied as Markdown");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  const maxPillar = Math.max(1, ...retro.pillarMix.map((p) => p.count));

  return (
    <div className="px-4 sm:px-6 lg:px-10 py-8" style={{ background: C.paper, minHeight: "100vh" }}>
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div style={labelStyle()}>Monthly review</div>
            <h1 className="text-2xl sm:text-3xl font-bold mt-1" style={{ color: C.ink }}>
              Monthly Retro
            </h1>
            <p className="text-sm mt-1" style={{ color: C.muted }}>
              What shipped, what worked, what we learned, and what to focus on next month.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div
              className="flex items-center gap-1 rounded-lg px-1 py-1"
              style={{ background: C.white, border: `1.5px solid ${C.border}` }}
            >
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setSelectedMonth((d) => addMonths(d, -1))}
                className="p-1.5 rounded hover:bg-muted"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2 text-sm font-semibold min-w-[132px] text-center" style={{ color: C.ink }}>
                {monthLabel(selectedMonth)}
              </span>
              <button
                type="button"
                aria-label="Next month"
                disabled={!canGoNext}
                onClick={() => setSelectedMonth((d) => addMonths(d, 1))}
                className="p-1.5 rounded hover:bg-muted disabled:opacity-35"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={copyRetro}
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold"
              style={{ background: C.navy, color: "#fff" }}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy retro"}
            </button>
          </div>
        </div>

        {/* Summary KPI grid */}
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              label: "Posts published",
              value: loading ? "—" : String(retro.publishedCount),
              sub: formatDelta(retro.publishedCount, retro.prevPublishedCount) ?? `${retro.publishedContentCount} in Content library`,
            },
            {
              label: "Plan completion",
              value: loading ? "—" : `${retro.completionRate}%`,
              sub: `${retro.publishedCount} of ${retro.plannedCount} scheduled/created`,
            },
            {
              label: "Impressions",
              value: loading ? "—" : retro.totalImpressions.toLocaleString(),
              sub: formatDelta(retro.totalImpressions, retro.prevImpressions) ?? "Published posts",
            },
            {
              label: "Avg engagement",
              value: loading ? "—" : `${retro.engagementRate.toFixed(2)}%`,
              sub: formatDelta(retro.engagementRate, retro.prevEngagementRate, "%") ?? "Across measured posts",
            },
            {
              label: "Emails sent",
              value: loading ? "—" : String(retro.monthEmailsCount),
              sub: `${retro.emailRecipients} total recipients`,
            },
            {
              label: "Test reads",
              value: loading ? "—" : String(retro.monthReadsCount),
              sub: `${retro.monthLearnings.length} learning record${retro.monthLearnings.length === 1 ? "" : "s"}`,
            },
          ].map((m) => (
            <div key={m.label} style={cardStyle()}>
              <div style={labelStyle()}>{m.label}</div>
              <div className="text-2xl font-bold mt-2" style={{ color: C.ink }}>
                {m.value}
              </div>
              <div className="text-xs mt-1" style={{ color: C.muted }}>
                {m.sub}
              </div>
            </div>
          ))}
        </div>

        {/* Top posts + Pillar mix */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div style={cardStyle()}>
            <div className="flex items-center justify-between mb-4">
              <div style={labelStyle()}>Top performing posts</div>
              <button
                type="button"
                onClick={() => navigate("/app/analytics")}
                className="text-xs font-semibold"
                style={{ color: C.coral }}
              >
                Full analytics →
              </button>
            </div>
            {retro.topPosts.length === 0 ? (
              <p className="text-sm" style={{ color: C.muted }}>
                No published posts in {monthLabel(selectedMonth)} yet.
              </p>
            ) : (
              <div className="space-y-3">
                {retro.topPosts.map(({ post, metric }, idx) => (
                  <div
                    key={post.id}
                    className="rounded-xl p-3"
                    style={{ background: C.warmPaper }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold mb-0.5" style={{ color: C.muted }}>
                          #{idx + 1} · {(post.platforms?.[0] ?? "social").toUpperCase()}
                          {post.pillar ? ` · ${post.pillar}` : ""}
                        </div>
                        <div className="text-sm font-medium truncate" style={{ color: C.ink }}>
                          {postSnippet(post)}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-bold" style={{ color: C.coral }}>
                          {metric?.engagement_rate != null ? `${metric.engagement_rate.toFixed(2)}%` : "—"}
                        </div>
                        <div className="text-[11px]" style={{ color: C.muted }}>
                          {(metric?.impressions ?? 0).toLocaleString()} impr
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={cardStyle()}>
            <div style={labelStyle()} className="mb-4">
              Pillar coverage mix
            </div>
            {retro.pillarMix.length === 0 ? (
              <p className="text-sm" style={{ color: C.muted }}>
                Add content pillars to your strategy to track monthly coverage.
              </p>
            ) : (
              <div className="space-y-3">
                {retro.pillarMix.map((p) => (
                  <div key={p.name}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium truncate pr-2" style={{ color: C.ink }}>
                        {p.name}
                      </span>
                      <span style={{ color: p.count === 0 ? C.coral : C.muted }}>
                        {p.count === 0 ? "Missed" : `${p.count} post${p.count === 1 ? "" : "s"}`}
                      </span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden" style={{ background: C.warmPaper }}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${p.count === 0 ? 0 : Math.max(8, (p.count / maxPillar) * 100)}%`,
                          background: p.count === 0 ? C.border : C.navy,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Keep / Start / Stop */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div style={cardStyle()}>
            <div style={{ ...labelStyle(), color: C.sage }} className="mb-3">
              Keep doing
            </div>
            {retro.keep.length === 0 ? (
              <p className="text-sm" style={{ color: C.muted }}>
                Publish a few posts to surface what's working best.
              </p>
            ) : (
              <ul className="space-y-2 text-sm" style={{ color: C.ink }}>
                {retro.keep.map((item) => (
                  <li key={item} className="leading-relaxed">• {item}</li>
                ))}
              </ul>
            )}
          </div>

          <div style={cardStyle()}>
            <div style={{ ...labelStyle(), color: C.coral }} className="mb-3">
              Start next month
            </div>
            {retro.startItems.length === 0 ? (
              <p className="text-sm" style={{ color: C.muted }}>
                Solid coverage — maintain cadence and keep testing hooks.
              </p>
            ) : (
              <div className="space-y-3">
                {retro.startItems.map((item) => (
                  <div key={item.text} className="text-sm leading-relaxed" style={{ color: C.ink }}>
                    <p>• {item.text}</p>
                    {item.route && (
                      <button
                        type="button"
                        onClick={() => navigate(item.route!)}
                        className="mt-1 inline-flex items-center gap-1 text-xs font-semibold"
                        style={{ color: C.coral }}
                      >
                        Act on this <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={cardStyle()}>
            <div style={labelStyle()} className="mb-3">
              Stop / tighten
            </div>
            {retro.stop.length === 0 ? (
              <p className="text-sm" style={{ color: C.muted }}>
                Nothing flagged this month. Execution looks healthy.
              </p>
            ) : (
              <ul className="space-y-2 text-sm" style={{ color: C.ink }}>
                {retro.stop.map((item) => (
                  <li key={item} className="leading-relaxed">• {item}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Learnings from this month */}
        <div style={cardStyle()}>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" style={{ color: C.coral }} />
              <div style={labelStyle()}>What we learned in {monthLabel(selectedMonth)}</div>
            </div>
            <button
              type="button"
              onClick={() => navigate("/app/analytics")}
              className="text-xs font-semibold"
              style={{ color: C.coral }}
            >
              Manage test reads →
            </button>
          </div>
          {retro.monthLearnings.length === 0 ? (
            <p className="text-sm" style={{ color: C.muted }}>
              No Day-7 / Day-14 learning records were generated in {monthLabel(selectedMonth)}.
            </p>
          ) : (
            <div className="space-y-3">
              {retro.monthLearnings.map((rec) => (
                <div
                  key={rec.id}
                  className="rounded-xl p-4"
                  style={{ background: C.warmPaper, border: `1px solid ${C.border}` }}
                >
                  <div className="flex items-center gap-2 mb-2 text-xs font-semibold" style={{ color: C.navy }}>
                    <span>Day {rec.read_day} read</span>
                    <span className="capitalize" style={{ color: C.muted }}>· {rec.evidence_strength} evidence</span>
                  </div>
                  <p className="text-sm leading-relaxed" style={{ color: C.ink }}>
                    {rec.summary}
                  </p>
                  {rec.what_changed && (
                    <p className="text-xs mt-2 font-medium" style={{ color: C.coral }}>
                      Next month: {rec.what_changed}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

