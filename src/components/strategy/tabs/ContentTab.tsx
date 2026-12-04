import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ChevronDown, Calendar as CalendarIcon, Download, FileText, Mail, Mic, Loader2, Zap } from "lucide-react";
import { useStrategyEditor } from "@/hooks/useStrategyEditor";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { formatDateUS } from "@/lib/utils";
import {
  ensureItemIds,
  resolveCalendarDates,
  fetchOverrides,
  type CalendarOverride,
  type ResolvedCalendarItem,
} from "@/lib/contentCalendar";

function platformIcon(p: string) {
  const s = (p || "").toLowerCase();
  if (s.includes("email") || s.includes("newsletter")) return <Mail className="h-3.5 w-3.5" />;
  if (s.includes("podcast")) return <Mic className="h-3.5 w-3.5" />;
  return <FileText className="h-3.5 w-3.5" />;
}

function downloadCsv(rows: any[]) {
  const headers = ["date", "day", "platform", "contentType", "topic", "theme", "week", "status"];
  const csv = [headers.join(",")].concat(
    rows.map((r) => headers.map((h) => `"${(r[h] ?? "").toString().replace(/"/g, '""')}"`).join(","))
  ).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `content-calendar-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  URL.revokeObjectURL(url);
}

function groupByWeek(items: any[]) {
  const map = new Map<number, any[]>();
  for (const it of items) {
    const w = it.week ?? 1;
    if (!map.has(w)) map.set(w, []);
    map.get(w)!.push(it);
  }
  return Array.from(map.entries()).sort((a, b) => a[0] - b[0]).map(([week, items]) => ({ week, items }));
}

export function ContentTab() {
  const { strategy, setEnhanced, saveNow } = useStrategyEditor();
  const navigate = useNavigate();
  const [generating, setGenerating] = useState(false);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const ef = (strategy?.enhanced_foundation || {}) as any;
      const { data, error } = await supabase.functions.invoke("generate-execution-plan", { body: { strategy } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const merged = { ...ef, quarterlyThemes: data.quarterlyThemes, contentCalendar: data.contentCalendar, channelStrategy: data.channelStrategy, successMetrics: data.successMetrics, actionPlan: data.actionPlan };
      setEnhanced([], merged);
      await saveNow();
      toast.success("Content plan generated");
    } catch (e: any) {
      toast.error("Could not generate content plan", { description: e?.message || "Try again in a moment." });
    } finally {
      setGenerating(false);
    }
  };
  const { user } = useAuth();
  const ef = (strategy?.enhanced_foundation || {}) as any;
  const themes: any[] = ef.quarterlyThemes || [];
  const rawCalendar: any[] = ef.contentCalendar || [];
  const pillarsRaw = strategy?.content_pillars;
  const pillars: any[] = Array.isArray(pillarsRaw)
    ? pillarsRaw.map((p: any) => (typeof p === "string" ? { name: p } : p))
    : [];
  const [expanded, setExpanded] = useState<string | null>(themes[0]?.quarter || null);
  const [overrides, setOverrides] = useState<CalendarOverride[]>([]);
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    (async () => {
      const rows = await fetchOverrides(user.id);
      if (!cancelled) setOverrides(rows);
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  const calendar: ResolvedCalendarItem[] = useMemo(() => {
    const { items } = ensureItemIds(rawCalendar);
    return resolveCalendarDates(items, overrides);
  }, [rawCalendar, overrides]);

  if (!themes.length && !calendar.length && pillars.length === 0) {
    return (
      <Card className="report-card p-10 border-dashed border-border bg-background text-center">
        <h3 className="font-display text-2xl mb-2">No content plan yet</h3>
        <p className="text-sm text-muted-foreground max-w-md mx-auto mb-6">Generate your execution plan to populate quarterly themes and a 30-day content calendar.</p>
        <button
          onClick={handleGenerate}
          disabled={generating}
          style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "#FF6B5C", color: "#fff", border: "none", borderRadius: 10, padding: "12px 24px", fontWeight: 700, fontSize: 14, cursor: generating ? "not-allowed" : "pointer", opacity: generating ? 0.7 : 1 }}
        >
          {generating ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Zap size={14} />}
          {generating ? "Generating…" : "Generate execution plan"}
        </button>
      </Card>
    );
  }

  const weeks = groupByWeek(calendar);

  return (
    <div className="space-y-6 report-page">
      {pillars.length > 0 && (
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.1em] mb-3" style={{ color: "#9A9896" }}>
            Content pillars
          </div>
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(pillars.length, 5)}, minmax(0,1fr))` }}>
            {pillars.slice(0, 5).map((p: any, i: number) => {
              const dark = i === 0;
              return (
                <div
                  key={i}
                  className="p-4"
                  style={{
                    background: dark ? "#0E0F10" : "#FFFFFF",
                    color: dark ? "#FFFFFF" : "#0E0F10",
                    border: dark ? "1px solid #0E0F10" : "1px solid #ECEAE5",
                    borderRadius: 14,
                  }}
                >
                  <div className="text-[14px] font-semibold mb-1" style={{ color: dark ? "#FFFFFF" : "#0E0F10" }}>
                    {p.name || p.title || `Pillar ${i + 1}`}
                  </div>
                  {(p.description || p.summary) && (
                    <p className="text-[12px] leading-[1.55]" style={{ color: dark ? "rgba(255,255,255,0.7)" : "#6B6860" }}>
                      {p.description || p.summary}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {themes.length > 0 && (
        <Card className="report-card p-7 border-border shadow-soft">
          <div className="flex items-center justify-between mb-5">
            <div>
              <div className="text-xs uppercase tracking-[0.25em] text-muted-foreground mb-2">Quarterly content themes</div>
              <h3 className="font-display text-2xl tracking-[-0.02em]">A year of strategic content</h3>
            </div>
          </div>
          <div className="space-y-3">
            {themes.map((t: any) => {
              const isOpen = expanded === t.quarter;
              return (
                <Collapsible key={t.quarter} open={isOpen} onOpenChange={(o) => setExpanded(o ? t.quarter : null)}>
                  <div className="rounded-xl border border-border overflow-hidden">
                    <CollapsibleTrigger className="w-full flex items-start justify-between gap-4 p-5 text-left hover:bg-muted/40 transition-colors">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 mb-1.5">
                          <Badge className="bg-foreground text-background hover:bg-foreground border-0 text-[10px] tracking-[0.2em]">{t.quarter}</Badge>
                          <h4 className="font-display text-xl tracking-[-0.01em] truncate">{t.theme}</h4>
                        </div>
                        <p className="text-sm text-muted-foreground leading-relaxed">{t.overview}</p>
                      </div>
                      <ChevronDown className={`h-5 w-5 text-muted-foreground shrink-0 mt-1 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="px-5 pb-5 pt-1 border-t border-border bg-muted/20 space-y-5">
                        {t.strategicRationale && (
                          <div>
                            <div className="text-[10px] uppercase tracking-[0.25em] text-accent mb-2">Why this quarter</div>
                            <p className="text-sm leading-relaxed">{t.strategicRationale}</p>
                          </div>
                        )}
                        {Array.isArray(t.contentTopics) && t.contentTopics.length > 0 && (
                          <div>
                            <div className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground mb-3">Content topics, 12 weeks</div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {t.contentTopics.map((c: any) => (
                                <div key={c.week} className="flex gap-3 text-sm p-3 rounded-lg bg-background border border-border">
                                  <div className="font-display text-accent text-base leading-none w-7 shrink-0">{String(c.week).padStart(2, "0")}</div>
                                  <div className="min-w-0">
                                    <div className="font-medium leading-snug">{c.topic}</div>
                                    {c.angle && <div className="text-xs text-muted-foreground mt-0.5">{c.angle}</div>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {t.contentMix && (
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            {Object.entries(t.contentMix).filter(([_, v]) => v).map(([k, v]) => (
                              <div key={k} className="p-3 rounded-lg bg-accent-soft/40">
                                <div className="text-[10px] uppercase tracking-[0.25em] text-accent mb-1">{k}</div>
                                <div className="text-sm">{v as string}</div>
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-border">
                          {t.successMetric && (
                            <div><span className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground mr-2">Success metric</span><span className="text-sm">{t.successMetric}</span></div>
                          )}
                          {t.cta && (
                            <div><span className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground mr-2">CTA</span><span className="text-sm">{t.cta}</span></div>
                          )}
                        </div>
                      </div>
                    </CollapsibleContent>
                  </div>
                </Collapsible>
              );
            })}
          </div>
        </Card>
      )}

      {calendar.length > 0 && (
        <Card className="report-card p-7 border-border shadow-soft">
          <div className="flex items-center justify-between mb-5">
            <div>
              <div className="text-xs uppercase tracking-[0.25em] text-muted-foreground mb-2 flex items-center gap-2"><CalendarIcon className="h-3.5 w-3.5" /> Next 30 days</div>
              <h3 className="font-display text-2xl tracking-[-0.02em]">Content calendar preview</h3>
            </div>
            <Button variant="outline" size="sm" className="rounded-lg" onClick={() => downloadCsv(calendar)}>
              <Download className="mr-2 h-3.5 w-3.5" /> CSV
            </Button>
          </div>
          <div className="space-y-5">
            {weeks.map(({ week, items }) => (
              <div key={week}>
                <div className="text-[10px] uppercase tracking-[0.25em] text-accent mb-3">Week {week}</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {items.map((item, i) => (
                    <div key={i} className="p-4 rounded-lg border border-border bg-background">
                      <div className="flex items-center justify-between mb-2 text-xs text-muted-foreground">
                       <span className="font-medium">{item.day} · {formatDateUS(item.resolvedDate || item.date)}</span>
                        <span className="inline-flex items-center gap-1.5 text-accent">{platformIcon(item.platform)} {item.platform}</span>
                      </div>
                      <div className="text-sm font-medium leading-snug mb-2">{item.topic}</div>
                      {item.theme && <div className="text-xs text-muted-foreground mb-2 truncate">{item.theme}</div>}
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const params = new URLSearchParams();
                            if (item.topic) params.set("prompt", item.topic);
                            if (item.platform) params.set("platform", item.platform);
                            if (item.theme) params.set("pillar", item.theme);
                            if (item.contentType) params.set("contentType", item.contentType);
                            navigate(`/app/content?${params.toString()}`);
                          }}
                          className="text-xs font-medium text-accent hover:underline"
                        >
                          Draft content →
                        </button>
                        {item.estimatedLength && <span className="text-[10px] text-muted-foreground">{item.estimatedLength}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}