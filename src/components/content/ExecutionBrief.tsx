import { useState } from "react";
import { ChevronDown, ChevronUp, Compass } from "lucide-react";

export interface ExecutionBriefInput {
  topic?: string | null;
  pillar?: string | null;
  platform?: string | null;
  note?: string | null;
  campaignGoal?: string | null;
  strategy?: {
    positioning_statement?: string | null;
    pain_point?: string | null;
    business_goal?: string | null;
    success_definition?: string | null;
    content_pillars?: unknown;
    enhanced_foundation?: unknown;
  } | null;
}

export interface ExecutionBriefData {
  headline: string;
  items: Array<{ label: string; value: string }>;
}

function asObj(v: unknown): Record<string, any> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {};
}

function clean(s: unknown): string {
  return typeof s === "string" ? s.trim() : "";
}

function findPillarDescription(pillarsRaw: unknown, pillar: string): string {
  if (!pillar || !Array.isArray(pillarsRaw)) return "";
  const needle = pillar.trim().toLowerCase();
  for (const p of pillarsRaw) {
    if (typeof p === "string") continue;
    const obj = asObj(p);
    const name = clean(obj.name ?? obj.title).toLowerCase();
    if (name && (name === needle || name.includes(needle) || needle.includes(name))) {
      return clean(obj.description ?? obj.purpose ?? obj.goal);
    }
  }
  return "";
}

function findChannelWhy(ef: Record<string, any>, platform: string): string {
  if (!platform) return "";
  const needle = platform.toLowerCase();
  const cs = asObj(ef.channelStrategy);
  for (const key of ["primary", "secondary", "tertiary"]) {
    const ch = asObj(cs[key]);
    const name = clean(ch.platform ?? ch.name).toLowerCase();
    if (!name) continue;
    if (needle.includes(name) || name.includes(needle)) {
      if (Array.isArray(ch.rationale) && ch.rationale[0]) return clean(ch.rationale[0]);
      if (ch.why) return clean(ch.why);
    }
  }
  const dist = asObj(ef.distribution);
  if (Array.isArray(dist.recommendedChannels)) {
    for (const rc of dist.recommendedChannels) {
      const obj = asObj(rc);
      const name = clean(obj.name ?? obj.platform).toLowerCase();
      if (name && (needle.includes(name) || name.includes(needle))) {
        return clean(obj.why);
      }
    }
  }
  return "";
}

function findPlanTheme(ef: Record<string, any>, topic: string, pillar: string): string {
  const ap = asObj(ef.actionPlan ?? ef.weeklyActionPlan);
  const week1 = asObj(ap.week1);
  const monthTheme = clean(ap.month1Theme ?? week1.theme ?? week1.title ?? week1.focus);
  // If the calendar/contentCalendar contains a matching slot brief, prefer it.
  if (Array.isArray(ef.contentCalendar)) {
    const needle = `${topic} ${pillar}`.trim().toLowerCase();
    for (const slot of ef.contentCalendar) {
      const s = asObj(slot);
      const sTopic = clean(s.topic ?? s.title ?? s.hook).toLowerCase();
      const sGoal = clean(s.goal ?? s.why ?? s.brief ?? s.angle ?? s.purpose);
      if (sGoal && sTopic && needle && (needle.includes(sTopic) || sTopic.includes(topic.toLowerCase()))) {
        return sGoal;
      }
    }
  }
  return monthTheme;
}

export function buildExecutionBrief(input: ExecutionBriefInput): ExecutionBriefData | null {
  const strategy = input.strategy ?? null;
  const ef = asObj(strategy?.enhanced_foundation);
  const items: Array<{ label: string; value: string }> = [];

  const note = clean(input.note);
  if (note) items.push({ label: "Brief", value: note });

  const campaignGoal = clean(input.campaignGoal);
  if (campaignGoal) items.push({ label: "Campaign goal", value: campaignGoal });

  const pillar = clean(input.pillar);
  if (pillar) {
    const desc = findPillarDescription(strategy?.content_pillars, pillar);
    items.push({
      label: "Pillar role",
      value: desc ? `${pillar} — ${desc}` : pillar,
    });
  }

  const planTheme = findPlanTheme(ef, clean(input.topic), pillar);
  if (planTheme) items.push({ label: "30-day focus", value: planTheme });

  const channelWhy = findChannelWhy(ef, clean(input.platform));
  if (channelWhy) items.push({ label: "Channel role", value: channelWhy });

  const goal = clean(strategy?.business_goal ?? strategy?.success_definition);
  if (goal && items.length < 3) {
    items.push({ label: "Strategy goal", value: goal });
  }

  const positioning = clean(strategy?.positioning_statement);
  if (positioning && items.length < 2) {
    items.push({ label: "Positioning anchor", value: positioning });
  }

  if (items.length === 0) return null;

  return {
    headline: items[0].value.length > 96 ? `${items[0].value.slice(0, 93)}…` : items[0].value,
    items,
  };
}

export function ExecutionBrief({
  input,
  defaultOpen = false,
  className = "",
}: {
  input: ExecutionBriefInput;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const brief = buildExecutionBrief(input);
  if (!brief) return null;

  return (
    <div
      className={`rounded-lg border border-border/80 bg-muted/35 px-3 py-2 text-xs ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground/85 min-w-0">
          <Compass className="h-3.5 w-3.5 shrink-0 text-accent" />
          <span className="shrink-0">Why this post matters</span>
          {!open && (
            <span className="truncate font-normal text-muted-foreground">
              — {brief.headline}
            </span>
          )}
        </span>
        {open ? (
          <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
      </button>
      {open && (
        <div className="mt-2 space-y-1.5 border-t border-border/60 pt-2">
          {brief.items.map((it) => (
            <div key={it.label} className="leading-relaxed">
              <span className="font-semibold text-foreground/80">{it.label}: </span>
              <span className="text-muted-foreground">{it.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

