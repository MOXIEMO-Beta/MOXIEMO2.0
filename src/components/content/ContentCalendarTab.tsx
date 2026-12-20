import { useMemo, useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { usePlan } from "@/hooks/usePlan";
import { aiErrorMessage } from "@/lib/aiErrors";
import { ExecutionBrief } from "@/components/content/ExecutionBrief";
import { toast } from "sonner";
import {
  DndContext,
  useDraggable,
  useDroppable,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  ensureItemIds,
  persistItemIdBackfill,
  resolveCalendarDates,
  groupByWeek as groupResolvedByWeek,
  fetchOverrides,
  swapCalendarItems,
  type ResolvedCalendarItem,
  type CalendarOverride,
} from "@/lib/contentCalendar";
import {
  Calendar as CalendarIcon,
  Download,
  Sparkles,
  X,
  RefreshCw,
  Send,
  Linkedin,
  Instagram,
  Facebook,
  Mail,
  Twitter,
  FileText,
  Loader2,
  Copy,
  BookmarkPlus,
  CalendarClock,
  Check,
  LayoutGrid,
  List,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

// ---------- Types ----------
type CalItem = {
  date?: string;
  day?: string;
  platform?: string;
  topic?: string;
  title?: string;
  theme?: string;
  pillar?: string;
  contentType?: string;
};

// ---------- Platform helpers ----------
function platformKey(p?: string): "linkedin" | "instagram" | "email" | "facebook" | "twitter" | "other" {
  const s = (p || "").toLowerCase();
  if (s.includes("linkedin")) return "linkedin";
  if (s.includes("instagram")) return "instagram";
  if (s.includes("email") || s.includes("newsletter")) return "email";
  if (s.includes("facebook")) return "facebook";
  if (s.includes("twitter") || s.includes("x /") || s.trim() === "x") return "twitter";
  return "other";
}

function PlatformIcon({ platform, size = 16 }: { platform?: string; size?: number }) {
  const k = platformKey(platform);
  const style = { width: size, height: size } as const;
  if (k === "linkedin") return <Linkedin style={style} fill="#0A66C2" color="#0A66C2" />;
  if (k === "instagram") return <Instagram style={style} color="#C13584" />;
  if (k === "email") return <Mail style={style} color="#E85A46" />;
  if (k === "facebook") return <Facebook style={style} fill="#1877F2" color="#1877F2" />;
  if (k === "twitter") return <Twitter style={style} color="#15171C" />;
  return <FileText style={style} color="#9A9896" />;
}

function fullPlatformLabel(p?: string): string {
  const k = platformKey(p);
  if (k === "linkedin") return "LinkedIn Post";
  if (k === "instagram") return "Instagram Caption";
  if (k === "email") return "Newsletter Section";
  if (k === "facebook") return "Facebook Post";
  if (k === "twitter") return "X / Twitter";
  return p || "LinkedIn Post";
}

function lengthHint(p?: string): string {
  const k = platformKey(p);
  if (k === "linkedin") return "Targeting 150–200 words — optimal for LinkedIn reach and saves";
  if (k === "instagram") return "Targeting 125 char hook + 300 char body — hook must land before 'more' cutoff";
  if (k === "email") return "Targeting 200–350 words — one topic, one CTA, scannable";
  if (k === "facebook") return "Targeting 40–80 words — concise posts get 3× the reach on Facebook";
  if (k === "twitter") return "Targeting 240–260 characters — just under the limit for quote-tweet room";
  return "Targeting platform-optimal length";
}

// ---------- Date helpers ----------
function parseDate(s?: string): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function fmtShort(d: Date): string {
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
function fmtCard(d: Date): string {
  const day = d.toLocaleDateString(undefined, { weekday: "short" });
  return `${day} · ${fmtShort(d)}`;
}

function downloadCsv(rows: ResolvedCalendarItem[]) {
  const headers = ["date", "platform", "topic", "pillar"] as const;
  const csv = [headers.join(",")]
    .concat(
      rows.map((r) =>
        headers
          .map((h) => {
            const v = h === "date" ? r.resolvedDate : (r as any)[h];
            return `"${(v ?? "").toString().replace(/"/g, '""')}"`;
          })
          .join(","),
      ),
    )
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `content-calendar-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- Main component ----------
export default function ContentCalendarTab({ strategy, loading: strategyLoading, onSaved, onStrategyUpdate }: { strategy: any; loading?: boolean; onSaved?: (item: any, status: "draft" | "scheduled") => void; onStrategyUpdate?: (s: any) => void }) {
  const { user } = useAuth();
  const { checkGenerationLimit, handleGenerationResponse } = usePlan();
  const [generating, setGenerating] = useState(false);

  async function handleGenerate() {
    if (generating) return;
    if (!strategy?.id) return;
    const allowed = await checkGenerationLimit();
    if (!allowed) return;
    setGenerating(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-execution-plan", { body: { strategy } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (!data?.contentCalendar?.length) throw new Error("Calendar returned empty — please try again.");
      const { data: fresh } = await supabase
        .from("strategies")
        .select("positioning_statement, ideal_client, pain_point, transformation, voice_attributes, anti_positioning, methodology, primary_channel, content_pillars, enhanced_foundation")
        .eq("id", strategy.id)
        .maybeSingle();
      if (fresh) onStrategyUpdate?.(fresh);
      toast.success("Content calendar ready!");
    } catch (e: any) {
      toast.error("Couldn't generate calendar", { description: e?.message || "Try again in a moment." });
    } finally {
      setGenerating(false);
    }
  }

  const ef = (strategy?.enhanced_foundation || {}) as any;
  const calRaw: CalItem[] = Array.isArray(ef.contentCalendar) ? ef.contentCalendar : [];

  // Ensure every item has a stable item_id (backfill on first load if missing).
  const { items: itemsWithIds, mutated } = useMemo(() => ensureItemIds(calRaw), [calRaw]);
  useEffect(() => {
    if (mutated && user?.id) {
      void persistItemIdBackfill(user.id, strategy, itemsWithIds);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutated, user?.id]);

  const [overrides, setOverrides] = useState<CalendarOverride[]>([]);
  const [overridesLoaded, setOverridesLoaded] = useState(false);
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    (async () => {
      const rows = await fetchOverrides(user.id);
      if (!cancelled) {
        setOverrides(rows);
        setOverridesLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  async function refetchOverrides() {
    if (!user?.id) return;
    const rows = await fetchOverrides(user.id);
    setOverrides(rows);
  }

  const calendar: (ResolvedCalendarItem & { _d: Date | null; _i: number })[] = useMemo(() => {
    const resolved = resolveCalendarDates(itemsWithIds, overrides);
    const sorted = [...resolved].sort((a, b) => (a.resolvedDate || "").localeCompare(b.resolvedDate || ""));

    // Rebase stored dates to start from today if the first date is more than 6 days in the past.
    // This ensures the calendar always shows upcoming content, regardless of when the plan was generated.
    const todayLocal = (() => {
      const n = new Date();
      return new Date(n.getFullYear(), n.getMonth(), n.getDate());
    })();
    const firstResolved = sorted.find((it) => it.resolvedDate)?.resolvedDate;
    const firstDate = firstResolved ? new Date(firstResolved + "T00:00:00") : null;
    const offsetDays = firstDate && todayLocal.getTime() - firstDate.getTime() > 6 * 86400000
      ? Math.round((todayLocal.getTime() - firstDate.getTime()) / 86400000)
      : 0;

    return sorted.map((it, i) => {
      let resolvedDate = it.resolvedDate;
      if (offsetDays > 0 && resolvedDate) {
        const d = new Date(resolvedDate + "T00:00:00");
        d.setDate(d.getDate() + offsetDays);
        resolvedDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      }
      return { ...it, resolvedDate, _i: i, _d: parseDate(resolvedDate) };
    });
  }, [itemsWithIds, overrides]);

  const weeks = useMemo(() => {
    const out: { week: number; items: typeof calendar }[] = [];
    for (let i = 0; i < calendar.length; i += 7) {
      out.push({ week: Math.floor(i / 7) + 1, items: calendar.slice(i, i + 7) });
    }
    return out;
  }, [calendar]);

  const [moreExpanded, setMoreExpanded] = useState(false);
  const [openPost, setOpenPost] = useState<CalItem | null>(null);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());
  const [calView, setCalView] = useState<"week" | "month">("month");

  // Month view: derive the month anchor from the first dated post.
  const firstDate = useMemo(() => {
    for (const it of calendar) { if (it._d) return it._d; }
    return new Date();
  }, [calendar]);
  const [monthOffset, setMonthOffset] = useState(0);
  const viewMonth = useMemo(() => {
    const d = new Date(firstDate.getFullYear(), firstDate.getMonth() + monthOffset, 1);
    return d;
  }, [firstDate, monthOffset]);

  // Build a 6-row × 7-col grid for the viewed month.
  const monthGrid = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    // Start grid on Monday (ISO week): 0=Mon … 6=Sun
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const cells: (Date | null)[] = [];
    for (let i = 0; i < totalCells; i++) {
      const dayNum = i - startOffset + 1;
      cells.push(dayNum >= 1 && dayNum <= daysInMonth ? new Date(year, month, dayNum) : null);
    }
    // Group into rows of 7
    const rows: (Date | null)[][] = [];
    for (let r = 0; r < cells.length / 7; r++) rows.push(cells.slice(r * 7, r * 7 + 7));
    return rows;
  }, [viewMonth]);

  // Index posts by YYYY-MM-DD for O(1) lookup in month grid.
  const postsByDate = useMemo(() => {
    const map = new Map<string, typeof calendar>();
    for (const it of calendar) {
      if (!it.resolvedDate) continue;
      const key = it.resolvedDate.slice(0, 10);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(it);
    }
    return map;
  }, [calendar]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  async function handleDragEnd(event: DragEndEvent) {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || !user?.id) return;
    const aId = String(active.id);
    const bId = String(over.id);
    if (aId === bId) return;
    const a = calendar.find((c) => c.item_id === aId);
    const b = calendar.find((c) => c.item_id === bId);
    if (!a || !b) return;
    // Optimistic swap
    const prev = overrides;
    const next = new Map(prev.map((o) => [o.item_id, o.override_date]));
    next.set(a.item_id, b.resolvedDate);
    next.set(b.item_id, a.resolvedDate);
    setOverrides(Array.from(next, ([item_id, override_date]) => ({ item_id, override_date })));
    setFlashIds(new Set([a.item_id, b.item_id]));
    setTimeout(() => setFlashIds(new Set()), 320);
    try {
      await swapCalendarItems(user.id, a, b);
      await refetchOverrides();
    } catch (e: any) {
      console.error(e);
      toast.error("Couldn't reorder", { description: e?.message });
      setOverrides(prev);
    }
  }

  if (strategyLoading || (calendar.length === 0 && !overridesLoaded)) {
    return (
      <div style={{ padding: "28px 0" }}>
        {[1, 2, 3].map((i) => (
          <div key={i} style={{ height: 80, borderRadius: 10, background: "#ECEAE5", marginBottom: 12, opacity: 0.5, animation: "pulse 1.5s ease-in-out infinite" }} />
        ))}
      </div>
    );
  }

  if (calendar.length === 0) {
    return (
      <div style={{ padding: "28px 0" }}>
        <div
          className="mx-auto text-center"
          style={{
            border: "1px solid #ECEAE5",
            borderRadius: 14,
            padding: 56,
            maxWidth: 520,
          }}
        >
          <CalendarIcon size={32} color="#ECEAE5" style={{ margin: "0 auto 12px" }} />
          <div style={{ fontSize: 15, fontWeight: 600, color: "#15171C", marginBottom: 6 }}>
            No content calendar yet
          </div>
          <div style={{ fontSize: 13, color: "#9A9896", marginBottom: 20 }}>
            Generate a 30-day content calendar built around your strategy.
          </div>
          <button
            onClick={handleGenerate}
            disabled={generating}
            style={{
              background: "#E85A46",
              color: "#fff",
              border: "none",
              borderRadius: 8,
              padding: "10px 18px",
              fontSize: 13,
              fontWeight: 600,
              cursor: generating ? "not-allowed" : "pointer",
              opacity: generating ? 0.75 : 1,
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            {generating ? <><Loader2 size={13} className="animate-spin" /> Generating…</> : "Generate content calendar →"}
          </button>
        </div>
      </div>
    );
  }

  const firstTwo = weeks.slice(0, 2);
  const lastTwo = weeks.slice(2);

  function weekRange(items: typeof calendar): string {
    const ds = items.map((i) => i._d).filter(Boolean) as Date[];
    if (ds.length === 0) return "";
    const a = ds[0];
    const b = ds[ds.length - 1];
    return `${fmtShort(a)} – ${fmtShort(b)}`;
  }

  function renderWeek(w: { week: number; items: typeof calendar }) {
    return (
      <div key={w.week} className="mb-8">
        <div className="flex items-center mb-3" style={{ gap: 10 }}>
          <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: "0.08em", color: "#9A9896" }}>
            WEEK {w.week}
          </span>
          <span style={{ fontSize: 11, color: "#9A9896" }}>{weekRange(w.items)}</span>
          <div style={{ flex: 1, height: 0.5, background: "#ECEAE5" }} />
          <span style={{ fontSize: 11, color: "#9A9896" }}>{w.items.length} posts</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
          {w.items.map((it: any, i: number) => (
            <PostCard
              key={it.item_id}
              item={it}
              onOpen={() => setOpenPost(it)}
              isDragging={activeDragId === it.item_id}
              flash={flashIds.has(it.item_id)}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      autoScroll={{ threshold: { x: 0, y: 0.15 } }}
      onDragStart={(e: DragStartEvent) => setActiveDragId(String(e.active.id))}
      onDragCancel={() => setActiveDragId(null)}
      onDragEnd={handleDragEnd}
    >
    <div style={{ padding: "28px 0" }}>
      <div className="flex items-start justify-between" style={{ marginBottom: 24 }}>
        <div>
          <div
            style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", color: "#9A9896", marginBottom: 4 }}
            className="uppercase"
          >
            CONTENT
          </div>
          <h2 style={{ fontSize: 20, fontWeight: 600, color: "#15171C", marginBottom: 3 }}>
            Content Calendar
          </h2>
          <p style={{ fontSize: 13, color: "#9A9896", margin: 0 }}>
            30 days from your strategy. {calView === "week" ? "Drag to reorder. " : ""}Click any post to generate.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {/* View toggle */}
          <div style={{ display: "flex", border: "1px solid #ECEAE5", borderRadius: 8, overflow: "hidden" }}>
            <button
              onClick={() => setCalView("week")}
              style={{
                display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 12px",
                fontSize: 12, fontWeight: 500, border: "none", cursor: "pointer",
                background: calView === "week" ? "#15171C" : "#fff",
                color: calView === "week" ? "#fff" : "#6B6B6B",
              }}
            >
              <List size={12} /> Week
            </button>
            <button
              onClick={() => setCalView("month")}
              style={{
                display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 12px",
                fontSize: 12, fontWeight: 500, border: "none", cursor: "pointer",
                background: calView === "month" ? "#15171C" : "#fff",
                color: calView === "month" ? "#fff" : "#6B6B6B",
                borderLeft: "1px solid #ECEAE5",
              }}
            >
              <LayoutGrid size={12} /> Month
            </button>
          </div>
          <button
            onClick={() => downloadCsv(calendar)}
            style={{
              display: "inline-flex", alignItems: "center", gap: 6,
              fontSize: 12, borderRadius: 8, padding: "6px 14px",
              border: "1px solid #ECEAE5", background: "#fff", color: "#15171C", cursor: "pointer",
            }}
          >
            <Download size={12} /> CSV
          </button>
        </div>
      </div>

      {calView === "month" ? (
        <MonthGrid
          viewMonth={viewMonth}
          monthGrid={monthGrid}
          postsByDate={postsByDate}
          onMonthPrev={() => setMonthOffset((o) => o - 1)}
          onMonthNext={() => setMonthOffset((o) => o + 1)}
          onOpen={(it) => setOpenPost(it)}
        />
      ) : (
        <>
          {firstTwo.map(renderWeek)}
          {lastTwo.length > 0 && (
            <>
              {!moreExpanded ? (
                <button
                  onClick={() => setMoreExpanded(true)}
                  style={{ background: "none", border: "none", color: "#E85A46", fontSize: 11, fontWeight: 500, cursor: "pointer", padding: "4px 0" }}
                >
                  Show {lastTwo.reduce((acc, w) => acc + w.items.length, 0)} more ↓
                </button>
              ) : (
                <>
                  {lastTwo.map(renderWeek)}
                  <button
                    onClick={() => setMoreExpanded(false)}
                    style={{ background: "none", border: "none", color: "#E85A46", fontSize: 11, fontWeight: 500, cursor: "pointer", padding: "4px 0" }}
                  >
                    Hide weeks 3 &amp; 4 ↑
                  </button>
                </>
              )}
            </>
          )}
        </>
      )}

      {openPost && (
        <GenerateModal
          item={openPost}
          strategy={strategy}
          user={user}
          onClose={() => setOpenPost(null)}
          onSaved={onSaved}
          checkGenerationLimit={checkGenerationLimit}
          handleGenerationResponse={handleGenerationResponse}
        />
      )}
    </div>
    </DndContext>
  );
}

// ---------- Month Grid ----------
const DOW_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function MonthGrid({
  viewMonth,
  monthGrid,
  postsByDate,
  onMonthPrev,
  onMonthNext,
  onOpen,
}: {
  viewMonth: Date;
  monthGrid: (Date | null)[][];
  postsByDate: Map<string, any[]>;
  onMonthPrev: () => void;
  onMonthNext: () => void;
  onOpen: (item: any) => void;
}) {
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  const monthLabel = viewMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  return (
    <div>
      {/* Month navigation */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <button onClick={onMonthPrev} style={{ background: "none", border: "1px solid #ECEAE5", borderRadius: 6, padding: "4px 8px", cursor: "pointer", display: "flex", alignItems: "center" }}>
          <ChevronLeft size={14} color="#6B6B6B" />
        </button>
        <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 14, fontWeight: 600, color: "#15171C" }}>
          {monthLabel}
        </span>
        <button onClick={onMonthNext} style={{ background: "none", border: "1px solid #ECEAE5", borderRadius: 6, padding: "4px 8px", cursor: "pointer", display: "flex", alignItems: "center" }}>
          <ChevronRight size={14} color="#6B6B6B" />
        </button>
      </div>

      {/* Day-of-week header */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, marginBottom: 4 }}>
        {DOW_LABELS.map((d) => (
          <div key={d} style={{ textAlign: "center", fontFamily: "'DM Sans Variable',sans-serif", fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", color: "#9A9896", padding: "4px 0", textTransform: "uppercase" }}>
            {d}
          </div>
        ))}
      </div>

      {/* Grid rows */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {monthGrid.map((row, ri) => (
          <div key={ri} style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
            {row.map((date, ci) => {
              if (!date) {
                return <div key={ci} style={{ minHeight: 90, borderRadius: 10, background: "#FAFAF8" }} />;
              }
              const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
              const posts = postsByDate.get(key) ?? [];
              const isToday = key === todayKey;
              const isCurrentMonth = date.getMonth() === viewMonth.getMonth();
              return (
                <div
                  key={ci}
                  style={{
                    minHeight: 90,
                    borderRadius: 10,
                    border: isToday ? "1.5px solid #E85A46" : "0.5px solid #ECEAE5",
                    background: isCurrentMonth ? "#fff" : "#FAFAF8",
                    padding: "6px 7px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 3,
                    opacity: isCurrentMonth ? 1 : 0.4,
                  }}
                >
                  <span style={{ fontFamily: "'DM Sans Variable',sans-serif", fontSize: 11, fontWeight: isToday ? 700 : 500, color: isToday ? "#E85A46" : "#15171C", lineHeight: 1 }}>
                    {date.getDate()}
                  </span>
                  {posts.slice(0, 3).map((it, pi) => (
                    <div
                      key={pi}
                      onClick={() => onOpen(it)}
                      style={{
                        display: "flex", alignItems: "center", gap: 4,
                        background: "#F7F5F1", borderRadius: 5, padding: "3px 6px",
                        cursor: "pointer", overflow: "hidden",
                        transition: "background 0.1s",
                      }}
                      onMouseEnter={(e) => ((e.currentTarget as HTMLDivElement).style.background = "#FEF1EE")}
                      onMouseLeave={(e) => ((e.currentTarget as HTMLDivElement).style.background = "#F7F5F1")}
                    >
                      <PlatformIcon platform={it.platform} size={10} />
                      <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 10, color: "#15171C", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", flex: 1 }}>
                        {it.topic || it.title || "Post"}
                      </span>
                    </div>
                  ))}
                  {posts.length > 3 && (
                    <span style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 10, color: "#9A9896", paddingLeft: 2 }}>
                      +{posts.length - 3} more
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Post Card ----------
function PostCard({
  item,
  onOpen,
  isDragging,
  flash,
}: {
  item: any;
  onOpen: () => void;
  isDragging?: boolean;
  flash?: boolean;
}) {
  const title = item.topic || item.title || "Untitled post";
  const pillar = item.pillar || item.theme || "";
  const d = item._d as Date | null;
  const { attributes, listeners, setNodeRef: setDragRef, transform } = useDraggable({ id: item.item_id });
  const { isOver, setNodeRef: setDropRef } = useDroppable({ id: item.item_id });
  const setRef = (el: HTMLElement | null) => {
    setDragRef(el);
    setDropRef(el);
  };
  const style: React.CSSProperties = {
    background: flash ? "#FEF1EE" : "#fff",
    border: isOver ? "1.5px solid #E85A46" : "0.5px solid #ECEAE5",
    borderRadius: 14,
    padding: "14px 16px",
    cursor: isDragging ? "grabbing" : "grab",
    opacity: isDragging ? 0.4 : 1,
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    transition: flash ? "background 0.3s ease" : "border-color 0.15s, background 0.3s ease",
    touchAction: "none",
  };
  return (
    <div
      ref={setRef}
      {...listeners}
      {...attributes}
      onClick={onOpen}
      style={style}
    >
      <div className="flex justify-between items-center" style={{ marginBottom: 8 }}>
        <span style={{ fontSize: 11, color: "#9A9896" }}>
          {d ? fmtCard(d) : item.day || ""}
        </span>
        <PlatformIcon platform={item.platform} />
      </div>
      <div style={{ fontSize: 13, fontWeight: 500, color: "#15171C", lineHeight: 1.4, marginBottom: 5 }}>
        {title}
      </div>
      {pillar && <div style={{ fontSize: 11, color: "#9A9896" }}>{pillar}</div>}
      <div style={{ marginTop: 10 }}>
        <span
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            fontSize: 11,
            fontWeight: 500,
            color: "#15171C",
            border: "1px solid #E85A46",
            borderRadius: 20,
            padding: "4px 10px",
            background: "transparent",
            cursor: "pointer",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = "#FEF1EE")}
          onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
        >
          <Sparkles size={11} /> Generate
        </span>
      </div>
    </div>
  );
}

// ---------- Generation Modal ----------
function GenerateModal({
  item,
  strategy,
  user,
  onClose,
  onSaved,
  checkGenerationLimit,
  handleGenerationResponse,
}: {
  item: any;
  strategy: any;
  user: any;
  onClose: () => void;
  onSaved?: (item: any, status: "draft" | "scheduled") => void;
  checkGenerationLimit: () => Promise<boolean>;
  handleGenerationResponse: (data: any, error: any) => boolean;
}) {
  const { brandId } = useBrand();
  const navigate = useNavigate();
  const title = item.topic || item.title || "Untitled post";
  const pillar = item.pillar || item.theme || "";
  const platformLabel = fullPlatformLabel(item.platform);
  const effectiveDate: string | null = item.resolvedDate ?? item.date ?? null;
  const d = (item._d as Date | null) ?? parseDate(effectiveDate ?? undefined);
  const dateStr = d ? fmtCard(d) : item.day || "";

  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [copied, setCopied] = useState(false);
  const loadingRef = useRef(true);

  // Close modal if user switches tabs while generation is still in progress — no token wasted.
  useEffect(() => {
    function handleVisibility() {
      if (document.hidden && loadingRef.current) {
        onClose();
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async () => {
    if (!(await checkGenerationLimit())) {
      onClose();
      return;
    }
    loadingRef.current = true;
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-content", {
        body: {
          topic: title,
          platform: platformLabel,
          contentType: item.contentType || "My take / Opinion",
          strategy,
          slot: { scheduled_date: effectiveDate, pillar: pillar || null },
          calendarContext: { title, pillar, date: effectiveDate, item_id: item.item_id ?? null },
        },
      });
      if (handleGenerationResponse(data, error)) {
        onClose();
        return;
      }
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      setBody(((data as any).body ?? "") as string);
    } catch (e: any) {
      toast.error(aiErrorMessage("content", e));
      onClose();
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  };

  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const wordCount = useMemo(() => {
    const t = body.trim();
    return t ? t.split(/\s+/).length : 0;
  }, [body]);

  async function copyText() {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy");
    }
  }

  async function saveDraft(status: "draft" | "scheduled" = "draft") {
    if (!user || !body || saving) return;
    setSaving(true);
    try {
      const scheduledAt = status === "scheduled" && effectiveDate ? new Date(effectiveDate).toISOString() : null;
      if (status === "scheduled" && !scheduledAt) {
        toast.error("No date set for this slot — saving as draft instead.");
        status = "draft";
      }
      const { data: saved, error } = await supabase.from("content_items").insert({
        user_id: user.id,
        ...(brandId ? { brand_id: brandId } : {}),
        platform: platformLabel,
        content_type: item.contentType || "My take / Opinion",
        topic: title,
        body,
        status,
        scheduled_for: scheduledAt,
      }).select().single();
      if (error) throw error;

      // Bridge to Social queue for social platforms
      const rawPlatform = platformLabel.toLowerCase();
      const targetPlatform = rawPlatform.includes("linkedin") ? "linkedin"
        : rawPlatform.includes("instagram") ? "instagram"
        : rawPlatform.includes("facebook") ? "facebook"
        : null;
      if (targetPlatform && saved) {
        await supabase.from("social_posts").upsert(
          {
            user_id: user.id,
            ...(brandId ? { brand_id: brandId } : {}),
            platforms: [targetPlatform],
            content_by_platform: { [targetPlatform]: body.trim() },
            status: status === "scheduled" ? "scheduled" : "pending_approval",
            scheduled_at: scheduledAt ?? null,
            topic: title || null,
            source: "content",
            source_content_item_id: saved.id,
          },
          { onConflict: "source_content_item_id" }
        );
        toast.success(status === "scheduled" ? "Scheduled" : "Saved to drafts", {
          action: { label: "Go to Social", onClick: () => navigate("/app/social") },
        });
      } else {
        toast.success(status === "scheduled" ? "Scheduled" : "Saved to drafts");
      }
      onSaved?.(saved, status);
      onClose();
    } catch (e: any) {
      toast.error("Couldn't save", { description: (e as Error)?.message });
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    if (!user || !body || publishing) return;
    const rawPlatform = platformLabel.toLowerCase();
    const targetPlatform = rawPlatform.includes("linkedin")
      ? "linkedin"
      : rawPlatform.includes("facebook")
      ? "facebook"
      : rawPlatform.includes("instagram")
      ? "instagram"
      : rawPlatform.includes("twitter") || rawPlatform.includes("x /")
      ? "twitter"
      : null;

    if (!targetPlatform) {
      toast.error(`Direct publishing not supported for ${platformLabel}`, {
        description: "Copy the content and post manually, or save to drafts.",
      });
      return;
    }

    const platformName = targetPlatform === "twitter" ? "X (Twitter)" :
      targetPlatform.charAt(0).toUpperCase() + targetPlatform.slice(1);

    setPublishing(true);
    try {
      const { data: conns } = await supabase.from("social_connections").select("platform").eq("user_id", user.id);
      const isConnected = (conns ?? []).some((c) => (c.platform ?? "").toLowerCase() === targetPlatform);
      if (!isConnected) {
        toast.error(`Connect ${platformName} in Settings to publish directly`, {
          action: { label: "Settings", onClick: () => window.location.assign("/app/settings") },
        });
        return;
      }
      const content = body.trim();
      if (!content) throw new Error("Post is empty");
      const { data, error } = await supabase.functions.invoke("publish-social-post", {
        body: { user_id: user.id, platform: targetPlatform, content },
      });
      if (error) throw error;
      if (data?.error === "multiple_destinations_available") {
        toast.error(`Multiple ${platformName} destinations found`, {
          description: "Open Social Queue to choose a destination before publishing.",
        });
        return;
      }
      if (data?.error) throw new Error(data.error);
      toast.success(`Published to ${platformName}.`);
      onClose();
    } catch (e: any) {
      toast.error("Publish failed", { description: (e as Error)?.message });
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(14,15,16,0.48)",
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff",
          borderRadius: 14,
          width: 520,
          maxWidth: "94vw",
          maxHeight: "90dvh",
          border: "0.5px solid #ECEAE5",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Header */}
        <div
          className="flex items-start justify-between"
          style={{ padding: "16px 20px", borderBottom: "0.5px solid #ECEAE5", gap: 12 }}
        >
          <div className="flex" style={{ gap: 10, minWidth: 0, flex: 1 }}>
            <div style={{ paddingTop: 2 }}>
              <PlatformIcon platform={item.platform} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 500, color: "#15171C" }}>{title}</div>
              <div style={{ fontSize: 11, color: "#9A9896", marginTop: 2 }}>
                {platformLabel} · {dateStr}
                {pillar ? ` · ${pillar}` : ""}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ background: "none", border: "none", color: "#9A9896", cursor: "pointer", padding: 0 }}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: "10px 20px 0" }}>
          <ExecutionBrief
            defaultOpen
            input={{
              topic: title,
              pillar,
              platform: platformLabel,
              note: (item as any).brief ?? (item as any).note ?? (item as any).why ?? null,
              strategy,
            }}
          />
        </div>

        {loading ? (
          <div
            style={{
              padding: "44px 20px",
              textAlign: "center",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 10,
            }}
          >
            <div
              style={{
                width: 32,
                height: 32,
                border: "2.5px solid #ECEAE5",
                borderTopColor: "#E85A46",
                borderRadius: "50%",
                animation: "spin 0.8s linear infinite",
              }}
            />
            <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
            <div style={{ fontSize: 13, color: "#9A9896" }}>
              Generating with your strategy and voice…
            </div>
            <div style={{ fontSize: 11, color: "#9A9896" }}>{lengthHint(item.platform)}</div>
          </div>
        ) : (
          <>
            <div
              style={{
                padding: "16px 20px",
                borderBottom: "0.5px solid #ECEAE5",
                overflowY: "auto",
                flex: 1,
                minHeight: 0,
              }}
            >
              <div
                className="flex items-center justify-between"
                style={{ marginBottom: 8 }}
              >
                <span
                  className="inline-flex items-center"
                  style={{ gap: 6, fontSize: 11, color: "#15171C" }}
                >
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: "50%",
                      background: "#22C55E",
                    }}
                  />
                  Ready
                </span>
                <span style={{ fontSize: 11, color: "#9A9896" }}>{wordCount} words</span>
              </div>
              <div style={{ fontSize: 13, color: "#15171C", lineHeight: 1.65, whiteSpace: "pre-wrap" }}>
                {body}
              </div>
            </div>

            {pillar && (
              <div
                style={{
                  padding: "8px 20px",
                  background: "#F7F5F1",
                  borderBottom: "0.5px solid #ECEAE5",
                  fontSize: 11,
                  color: "#9A9896",
                }}
              >
                Pillar: {pillar} — written to reinforce this strategic bucket in your brand voice.
              </div>
            )}

            <div style={{ padding: "14px 20px", display: "flex", flexDirection: "column", gap: 8 }}>
              {/* Row 1: Copy, Save draft, Schedule */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                <button
                  onClick={copyText}
                  disabled={saving || publishing}
                  style={{
                    border: "1px solid #ECEAE5",
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 500,
                    background: "#fff",
                    color: "#15171C",
                    padding: "9px 0",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 5,
                    opacity: (saving || publishing) ? 0.5 : 1,
                  }}
                >
                  {copied ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy</>}
                </button>
                <button
                  onClick={() => saveDraft("draft")}
                  disabled={saving || publishing}
                  style={{
                    border: "1px solid #ECEAE5",
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 500,
                    background: "#fff",
                    color: "#15171C",
                    padding: "9px 0",
                    cursor: saving ? "not-allowed" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 5,
                    opacity: (saving || publishing) ? 0.5 : 1,
                  }}
                >
                  {saving ? <Loader2 size={12} style={{ animation: "spin 0.8s linear infinite" }} /> : <BookmarkPlus size={12} />}
                  {saving ? "Saving…" : "Save draft"}
                </button>
                <button
                  onClick={() => saveDraft("scheduled")}
                  disabled={saving || publishing}
                  style={{
                    border: "1px solid #ECEAE5",
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 500,
                    background: "#fff",
                    color: "#15171C",
                    padding: "9px 0",
                    cursor: saving ? "not-allowed" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 5,
                    opacity: (saving || publishing) ? 0.5 : 1,
                  }}
                >
                  {saving ? <Loader2 size={12} style={{ animation: "spin 0.8s linear infinite" }} /> : <CalendarClock size={12} />}
                  Schedule
                </button>
              </div>

              {/* Row 2: Publish now */}
              <button
                onClick={handlePublish}
                disabled={saving || publishing}
                style={{
                  width: "100%",
                  background: publishing ? "#c94535" : "#E85A46",
                  color: "#fff",
                  border: "none",
                  borderRadius: 8,
                  fontSize: 13,
                  fontWeight: 600,
                  padding: "11px 0",
                  cursor: publishing ? "not-allowed" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  opacity: (saving || publishing) ? 0.8 : 1,
                }}
              >
                {publishing
                  ? <><Loader2 size={14} style={{ animation: "spin 0.8s linear infinite" }} /> Publishing…</>
                  : <><Send size={14} /> Publish now</>
                }
              </button>

              {/* Row 3: Regenerate */}
              <button
                onClick={() => { if (!loading) void run(); }}
                disabled={loading || saving || publishing}
                style={{
                  background: "none",
                  border: "none",
                  color: "#9A9896",
                  fontSize: 11,
                  cursor: (loading || saving || publishing) ? "not-allowed" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 4,
                  opacity: (loading || saving || publishing) ? 0.4 : 1,
                }}
              >
                <RefreshCw size={11} /> Regenerate
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}