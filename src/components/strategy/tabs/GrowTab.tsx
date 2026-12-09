import { useState, useEffect, startTransition } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Clock, ChevronDown, Loader2, Zap, Target, TrendingUp, Heart, Sparkles, CheckCircle2, FlaskConical } from "lucide-react";
import { useStrategyEditor } from "@/hooks/useStrategyEditor";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

// ── helpers ────────────────────────────────────────────────────────────────────

function stripMarkdown(t: string): string {
  if (!t) return t;
  return t.replace(/\*\*(.*?)\*\*/g, "$1").replace(/(^|[^*])\*(?!\s)([^*]+?)\*(?!\*)/g, "$1$2");
}

function normalizeWeek(raw: any, n: number): { title: string; tasks: any[] } {
  if (!raw) return { title: `Week ${n}`, tasks: [] };
  if (typeof raw === "string") {
    const s = raw.trim();
    if (s.startsWith("{") || s.startsWith("[")) {
      try { let p: any = JSON.parse(s); if (p && typeof p === "object") raw = p; } catch { /* fall through */ }
    }
  }
  if (typeof raw === "object" && Array.isArray(raw.tasks)) {
    const t = raw.theme ?? raw.title ?? raw.weekTheme ?? raw.focus ?? null;
    const title = typeof t === "string" && t.trim() ? t.trim() : `Week ${n}`;
    const tasks = raw.tasks.map((tk: any, i: number) => {
      if (!tk || typeof tk === "string") return { id: `w${n}-${i}`, task: tk || "" };
      const text = tk.task ?? tk.text ?? tk.content ?? "";
      return { ...tk, id: tk.id ?? `w${n}-${i}`, task: String(text), estimatedTime: tk.estimatedTime ?? tk.est };
    });
    return { title, tasks };
  }
  return { title: `Week ${n}`, tasks: [] };
}

// ── sub-components ─────────────────────────────────────────────────────────────

const C = {
  coral: "#E85A46", navy: "#0E0F10", paper: "#F7F5F1",
  white: "#FFFFFF", ink: "#15171C", muted: "#6B6860",
  border: "#ECEAE5", sage: "#7A8C6E",
};

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.muted, marginBottom: 14 }}>
      {children}
    </div>
  );
}

function InfoPill({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 12, padding: "14px 18px", marginBottom: 10 }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.muted, marginBottom: 6 }}>{label}</div>
      <p style={{ fontSize: 14, color: C.ink, lineHeight: 1.6, margin: 0 }}>{value}</p>
    </div>
  );
}

// 30 / 60 / 90-day milestones
function MilestonesSection({ strategy }: { strategy: any }) {
  const [planMonths, setPlanMonths] = useState<any[]>([]);
  const { user } = useAuth();
  const { brandId } = useBrand();

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const q = supabase.from("plan_months").select("*").order("month_number");
      const { data } = await (brandId ? q.eq("brand_id", brandId) : q.eq("user_id", user.id)).limit(3);
      if (!cancelled && data?.length) setPlanMonths(data);
    })();
    return () => { cancelled = true; };
  }, [user, brandId]);

  // Build milestones from plan_months rows or fall back to enhanced_foundation
  const ef = (strategy?.enhanced_foundation || {}) as any;
  const ap = ef.actionPlan || {};

  const months: Array<{ label: string; theme: string; milestones: string[] }> = planMonths.length
    ? planMonths.slice(0, 3).map((m) => ({
        label: m.month_label || `Month ${m.month_number}`,
        theme: m.focus_theme || "",
        milestones: Array.isArray(m.milestones)
          ? m.milestones.map((x: any) => typeof x === "string" ? x : x?.label || x?.metric || "").filter(Boolean)
          : [],
      }))
    : [
        { label: "30 days", theme: ap.month1Theme || "Build the foundation", milestones: ap.month1Milestones || [] },
        { label: "60 days", theme: ap.month2Theme || "Create momentum",      milestones: ap.month2Milestones || [] },
        { label: "90 days", theme: ap.month3Theme || "Drive results",        milestones: ap.month3Milestones || [] },
      ];

  const hasAny = months.some((m) => m.theme || m.milestones.length > 0);
  if (!hasAny) return null;

  const bgColors = [C.navy, "#1B2A3C", "#2A3B4E"];
  const labels = ["30 days", "60 days", "90 days"];

  return (
    <div style={{ marginBottom: 28 }}>
      <SectionLabel>Your 90-day plan</SectionLabel>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
        {months.map((m, i) => (
          <div key={i} style={{ background: bgColors[i] ?? C.navy, borderRadius: 14, padding: "20px 18px", color: C.white }}>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: C.coral, marginBottom: 8 }}>
              {labels[i]}
            </div>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: m.milestones.length ? 12 : 0, lineHeight: 1.35 }}>
              {m.theme || m.label}
            </div>
            {m.milestones.length > 0 && (
              <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
                {m.milestones.slice(0, 4).map((ml, j) => (
                  <li key={j} style={{ fontSize: 12, lineHeight: 1.5, color: "rgba(255,255,255,0.75)", display: "flex", gap: 8, marginBottom: 5 }}>
                    <span style={{ color: C.coral, flexShrink: 0 }}>·</span>{ml}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// Channels
function ChannelCard({ channel, level }: { channel: any; level: string }) {
  const [open, setOpen] = useState(level === "PRIMARY");
  if (!channel?.platform && !channel?.name) return null;
  const name = channel.platform || channel.name;
  const rationale: string[] = Array.isArray(channel.rationale)
    ? channel.rationale
    : channel.why ? [channel.why] : [];
  const isPrimary = level === "PRIMARY";
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div style={{ borderRadius: 12, border: `1px solid ${isPrimary ? C.ink : C.border}`, overflow: "hidden", background: isPrimary ? C.navy : C.white, marginBottom: 10 }}>
        <button
          onClick={() => setOpen(!open)}
          style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", background: "transparent", border: "none", cursor: "pointer", textAlign: "left" }}
        >
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: isPrimary ? C.coral : C.muted, marginBottom: 4 }}>{level} channel</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: isPrimary ? C.white : C.ink }}>{name}</div>
            {channel.posting_frequency && !open && (
              <div style={{ fontSize: 12, color: isPrimary ? "rgba(255,255,255,0.6)" : C.muted, marginTop: 2 }}>{channel.posting_frequency}</div>
            )}
          </div>
          <ChevronDown size={16} style={{ color: isPrimary ? "rgba(255,255,255,0.5)" : C.muted, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.2s", flexShrink: 0 }} />
        </button>
        <CollapsibleContent>
          <div style={{ padding: "0 20px 16px", borderTop: `1px solid ${isPrimary ? "rgba(255,255,255,0.1)" : C.border}` }}>
            {rationale.length > 0 && (
              <ul style={{ margin: "12px 0 0", padding: 0, listStyle: "none" }}>
                {rationale.slice(0, 4).map((r, i) => (
                  <li key={i} style={{ fontSize: 13, color: isPrimary ? "rgba(255,255,255,0.8)" : C.muted, lineHeight: 1.55, marginBottom: 6, display: "flex", gap: 8 }}>
                    <span style={{ color: C.coral, flexShrink: 0 }}>·</span>{r}
                  </li>
                ))}
              </ul>
            )}
            {channel.contentStrategy?.frequency && (
              <div style={{ marginTop: 12, fontSize: 12, color: isPrimary ? "rgba(255,255,255,0.6)" : C.muted }}>
                Cadence: {channel.contentStrategy.frequency}
              </div>
            )}
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

function ChannelsSection({ strategy }: { strategy: any }) {
  const ef = (strategy?.enhanced_foundation || {}) as any;
  const cs = ef.channelStrategy || {};
  const dist = ef.distribution || {};
  const rec: any[] = Array.isArray(dist.recommendedChannels) ? dist.recommendedChannels : [];

  const primary = cs.primary || (rec[0] ? { platform: rec[0].name, rationale: [rec[0].why] } : null);
  const secondary = cs.secondary || (rec[1] ? { platform: rec[1].name, rationale: [rec[1].why] } : null);
  const tertiary = cs.tertiary || (rec[2] ? { platform: rec[2].name, rationale: [rec[2].why] } : null);

  const hasFallback = !primary && strategy?.primary_channel;
  if (!primary && !hasFallback) return null;

  return (
    <div style={{ marginBottom: 28 }}>
      <SectionLabel>Channels</SectionLabel>
      {primary
        ? <>
            <ChannelCard channel={primary} level="PRIMARY" />
            {secondary && <ChannelCard channel={secondary} level="SECONDARY" />}
            {tertiary && <ChannelCard channel={tertiary} level="TERTIARY" />}
          </>
        : <InfoPill label="Primary channel" value={strategy.primary_channel} />
      }
      {dist.doubleDownOn && (
        <div style={{ background: "#EEF4EB", borderRadius: 10, padding: "12px 16px", marginTop: 8 }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.sage, marginBottom: 4 }}>Double down on</div>
          <p style={{ fontSize: 13, color: C.ink, margin: 0 }}>{dist.doubleDownOn}</p>
          {dist.doubleDownRationale && <p style={{ fontSize: 12, color: C.muted, margin: "4px 0 0" }}>{dist.doubleDownRationale}</p>}
        </div>
      )}
    </div>
  );
}

// Content pillars
function PillarsSection({ strategy }: { strategy: any }) {
  const pillarsRaw = strategy?.content_pillars;
  const pillars: any[] = Array.isArray(pillarsRaw)
    ? pillarsRaw.map((p: any) => typeof p === "string" ? { name: p } : p)
    : [];
  if (!pillars.length) return null;
  return (
    <div style={{ marginBottom: 28 }}>
      <SectionLabel>Content pillars</SectionLabel>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
        {pillars.slice(0, 5).map((p, i) => (
          <div key={i} style={{
            background: i === 0 ? C.navy : C.white,
            color: i === 0 ? C.white : C.ink,
            border: `1px solid ${i === 0 ? C.navy : C.border}`,
            borderRadius: 12, padding: "16px 14px",
          }}>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: p.description ? 6 : 0 }}>{p.name || `Pillar ${i + 1}`}</div>
            {p.description && <p style={{ fontSize: 12, lineHeight: 1.5, margin: 0, color: i === 0 ? "rgba(255,255,255,0.7)" : C.muted }}>{p.description}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

// Tests (test_ideas from DB)
function TestsSection({ strategy }: { strategy: any }) {
  const [tests, setTests] = useState<any[]>([]);
  const { user } = useAuth();
  const { brandId } = useBrand();

  // Also pull from enhanced_foundation as fallback
  const ef = (strategy?.enhanced_foundation || {}) as any;
  const efTests: any[] = Array.isArray(ef.tests) ? ef.tests
    : Array.isArray(ef.testIdeas) ? ef.testIdeas : [];

  useEffect(() => {
    if (!user || !strategy?.id) return;
    let cancelled = false;
    (async () => {
      const q = supabase.from("test_ideas").select("*").eq("strategy_id", strategy.id).order("sort_order");
      const { data } = await q;
      if (!cancelled && data?.length) setTests(data);
    })();
    return () => { cancelled = true; };
  }, [user, strategy?.id, brandId]);

  const displayTests = tests.length ? tests : efTests;
  if (!displayTests.length) return null;

  const effortColor = (e: string) => e === "low" ? "#7A8C6E" : e === "high" ? C.coral : C.muted;

  return (
    <div style={{ marginBottom: 28 }}>
      <SectionLabel>Tests this month</SectionLabel>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {displayTests.slice(0, 2).map((t, i) => (
          <div key={t.id || i} style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 18px" }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 8 }}>
              <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.coral }}>Test {i + 1}</div>
              {(t.effort || t.effort_level) && (
                <span style={{ fontSize: 10, fontWeight: 600, color: effortColor(t.effort || t.effort_level) }}>
                  {(t.effort || t.effort_level).toUpperCase()} effort
                </span>
              )}
            </div>
            <div style={{ fontSize: 14, fontWeight: 700, color: C.ink, marginBottom: 6 }}>{t.title}</div>
            {(t.hypothesis || t.description) && (
              <p style={{ fontSize: 12, color: C.muted, margin: "0 0 8px", lineHeight: 1.5 }}>{t.hypothesis || t.description}</p>
            )}
            {t.success_metric && (
              <div style={{ fontSize: 11, color: C.sage, fontWeight: 600 }}>Measure: {t.success_metric}</div>
            )}
            {t.channel && (
              <div style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>Channel: {t.channel}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// 4-week action plan
function ActionSection({ strategy, autoGenerate = false }: { strategy: any; autoGenerate?: boolean }) {
  const { setField, applyServerPatch } = useStrategyEditor();
  const [generating, setGenerating] = useState(false);
  const ef = (strategy?.enhanced_foundation || {}) as any;
  const plan = ef.actionPlan || ef.weeklyActionPlan || null;
  const completion = (strategy?.task_completion || {}) as Record<string, boolean>;

  const toggle = (id: string, v: boolean) => setField("task_completion", { ...completion, [id]: v });

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-execution-plan", { body: { strategy } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (!data?.actionPlan?.week1) throw new Error("Plan returned incomplete — please try again.");
      // Edge function already wrote merged data to DB via merge_enhanced_foundation RPC.
      // Fetch the fresh row so local state reflects exactly what DB has — no client-side merge.
      const { data: fresh } = await supabase
        .from("strategies")
        .select("enhanced_foundation")
        .eq("id", strategy.id)
        .maybeSingle();
      const freshEf = (fresh as any)?.enhanced_foundation ?? {
        ...(typeof strategy?.enhanced_foundation === "object" && !Array.isArray(strategy?.enhanced_foundation)
          ? strategy.enhanced_foundation : {}),
        quarterlyThemes: data.quarterlyThemes,
        contentCalendar: data.contentCalendar,
        channelStrategy: data.channelStrategy,
        successMetrics: data.successMetrics,
        actionPlan: data.actionPlan,
      };
      setGenerating(false);
      startTransition(() => {
        applyServerPatch({ enhanced_foundation: freshEf });
      });
      requestAnimationFrame(() => toast.success("Action plan ready"));
      return;
    } catch (e: any) {
      toast.error("Could not generate action plan", { description: e?.message });
    } finally {
      setGenerating(false);
    }
  };

  useEffect(() => {
    if (autoGenerate && !plan && !generating) handleGenerate();
  }, [autoGenerate]);

  const rawWeeks = plan ? [plan.week1, plan.week2, plan.week3, plan.week4] : [null, null, null, null];
  const weeks = rawWeeks.map((w, i) => normalizeWeek(w, i + 1));
  const hasAnyTasks = weeks.some((w) => w.tasks.length > 0);

  if (!plan || !hasAnyTasks) {
    return (
      <div style={{ marginBottom: 28 }}>
        <SectionLabel>4-week action plan</SectionLabel>
        <div style={{ background: C.white, border: `1px dashed ${C.border}`, borderRadius: 14, padding: "32px 24px", textAlign: "center" }}>
          <FlaskConical size={24} style={{ color: C.muted, margin: "0 auto 12px" }} />
          <p style={{ fontSize: 14, fontWeight: 600, color: C.ink, margin: "0 0 6px" }}>No action plan yet</p>
          <p style={{ fontSize: 13, color: C.muted, margin: "0 0 20px" }}>Generate your execution plan to get a 4-week quick-start guide.</p>
          <button
            onClick={handleGenerate}
            disabled={generating}
            style={{ display: "inline-flex", alignItems: "center", gap: 8, background: C.coral, color: "#fff", border: "none", borderRadius: 10, padding: "11px 22px", fontWeight: 700, fontSize: 13, cursor: generating ? "not-allowed" : "pointer", opacity: generating ? 0.7 : 1 }}
          >
            {generating ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : <Zap size={13} />}
            {generating ? "Generating…" : "Generate execution plan"}
          </button>
        </div>
      </div>
    );
  }

  const totalTasks = weeks.reduce((n, w) => n + w.tasks.length, 0);
  const totalDone = weeks.reduce((n, w) => n + w.tasks.filter((t: any) => completion[t.id]).length, 0);
  const pct = totalTasks ? Math.round((totalDone / totalTasks) * 100) : 0;

  return (
    <div style={{ marginBottom: 28 }}>
      <SectionLabel>4-week action plan</SectionLabel>
      {/* progress header */}
      <div style={{ background: C.navy, borderRadius: 14, padding: "18px 20px", marginBottom: 12, color: C.white }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>Quick start</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: C.coral }}>{pct}%</div>
        </div>
        <div style={{ height: 4, borderRadius: 2, background: "rgba(255,255,255,0.15)", overflow: "hidden" }}>
          <div style={{ width: `${Math.min(100, pct)}%`, height: "100%", background: C.coral }} />
        </div>
        <div style={{ fontSize: 11, color: "rgba(255,255,255,0.5)", marginTop: 6 }}>{totalDone} of {totalTasks} tasks complete</div>
      </div>
      {/* 2×2 grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {weeks.map((w, i) => {
          const done = w.tasks.filter((t: any) => completion[t.id]).length;
          return (
            <div key={i} style={{ background: C.white, border: `1px solid ${i === 0 ? C.coral : C.border}`, borderRadius: 12, padding: "16px 16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                <span style={{ fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 6, background: i === 0 ? C.coral : "#F0EFEC", color: i === 0 ? "#fff" : C.ink }}>
                  Week {i + 1}
                </span>
                <span style={{ fontSize: 13, fontWeight: 600, flex: 1, color: C.ink }}>{w.title}</span>
                {w.tasks.length > 0 && <span style={{ fontSize: 11, color: C.muted }}>{done}/{w.tasks.length}</span>}
              </div>
              {w.tasks.length === 0
                ? <p style={{ fontSize: 12, color: C.muted, fontStyle: "italic" }}>Tasks will appear after generation.</p>
                : (
                  <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                    {w.tasks.map((t: any) => {
                      const checked = !!completion[t.id];
                      return (
                        <li key={t.id} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 10px", borderRadius: 8, background: "#F7F5F1", marginBottom: 6, opacity: checked ? 0.6 : 1 }}>
                          <Checkbox checked={checked} onCheckedChange={(v) => toggle(t.id, !!v)} style={{ marginTop: 2 }} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{ fontSize: 12, lineHeight: 1.5, margin: 0, color: C.ink, textDecoration: checked ? "line-through" : "none" }}>
                              {stripMarkdown(String(t.task ?? ""))}
                            </p>
                            {t.estimatedTime && (
                              <span style={{ fontSize: 10, color: C.muted, display: "flex", alignItems: "center", gap: 4, marginTop: 2 }}>
                                <Clock size={10} /> {t.estimatedTime}
                              </span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )
              }
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Success metrics
function MetricsSection({ strategy }: { strategy: any }) {
  const ef = (strategy?.enhanced_foundation || {}) as any;
  const sm = ef.successMetrics;
  const primary = sm?.primary;

  const goal = strategy?.success_definition || strategy?.business_goal;
  if (!primary && !goal) return null;

  return (
    <div style={{ marginBottom: 28 }}>
      <SectionLabel>Success metrics</SectionLabel>
      {/* Primary goal card */}
      <div style={{ background: C.navy, borderRadius: 14, padding: "20px", marginBottom: 10, color: C.white }}>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.coral, marginBottom: 6 }}>Primary goal</div>
        <div style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.3 }}>{primary?.name || goal}</div>
        {(primary?.target?.weekly || primary?.target?.monthly || primary?.target?.total) && (
          <div style={{ display: "flex", gap: 12, marginTop: 14, flexWrap: "wrap" }}>
            {primary.target.weekly && (
              <div style={{ background: "rgba(255,255,255,0.08)", borderRadius: 8, padding: "10px 14px" }}>
                <div style={{ fontSize: 10, color: "rgba(255,255,255,0.5)", marginBottom: 2 }}>Weekly</div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>{primary.target.weekly}</div>
              </div>
            )}
            {primary.target.monthly && (
              <div style={{ background: "rgba(255,255,255,0.08)", borderRadius: 8, padding: "10px 14px" }}>
                <div style={{ fontSize: 10, color: "rgba(255,255,255,0.5)", marginBottom: 2 }}>Monthly</div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>{primary.target.monthly}</div>
              </div>
            )}
            {primary.target.total && (
              <div style={{ background: "rgba(255,255,255,0.08)", borderRadius: 8, padding: "10px 14px" }}>
                <div style={{ fontSize: 10, color: "rgba(255,255,255,0.5)", marginBottom: 2 }}>Target</div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>{primary.target.total}</div>
              </div>
            )}
          </div>
        )}
      </div>
      {/* Lead sources */}
      {Array.isArray(primary?.leadSources) && primary.leadSources.length > 0 && (
        <div style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 18px", marginBottom: 10 }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.muted, marginBottom: 10 }}>Projected lead sources</div>
          {primary.leadSources.map((s: any, i: number) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
              <span style={{ fontSize: 12, minWidth: 110, fontWeight: 500 }}>{s.source}</span>
              <div style={{ flex: 1, height: 6, background: "#F0EFEC", borderRadius: 3, overflow: "hidden" }}>
                <div style={{ width: `${Math.min(100, Number(s.percentage) || 0)}%`, height: "100%", background: C.coral, borderRadius: 3 }} />
              </div>
              <span style={{ fontSize: 11, color: C.muted, minWidth: 36, textAlign: "right" }}>{s.percentage}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Main export ─────────────────────────────────────────────────────────────────

export function GrowTab({ autoGenerate = false }: { autoGenerate?: boolean }) {
  const { strategy } = useStrategyEditor();
  if (!strategy) return null;

  return (
    <div>
      <MilestonesSection strategy={strategy} />
      <ChannelsSection strategy={strategy} />
      <PillarsSection strategy={strategy} />
      <TestsSection strategy={strategy} />
      <ActionSection strategy={strategy} autoGenerate={autoGenerate} />
      <MetricsSection strategy={strategy} />
    </div>
  );
}
