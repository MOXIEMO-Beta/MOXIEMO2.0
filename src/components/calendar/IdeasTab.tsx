import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Sparkles, RefreshCw, X, ArrowRight, AlertTriangle, Lightbulb, Mic, BookOpen, Mail } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { aiErrorMessage } from "@/lib/aiErrors";
import { usePlan } from "@/hooks/usePlan";
import { asArray } from "./helpers";

function isThisMonth(iso: string | null | undefined) {
  if (!iso) return false;
  const d = new Date(iso); const n = new Date();
  return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear();
}
function isThisWeek(iso: string | null | undefined) {
  if (!iso) return false;
  const d = new Date(iso); const n = new Date();
  const ws = new Date(n); ws.setDate(n.getDate() - n.getDay()); ws.setHours(0,0,0,0);
  const we = new Date(ws); we.setDate(ws.getDate() + 7);
  return d >= ws && d < we;
}

export default function IdeasTab({ ctx }: { ctx: any }) {
  const { strategy, socialPosts, emailSends, ideas, refresh, user, brandId, navigate } = ctx;
  const [loadingGen, setLoadingGen] = useState(false);
  const [addingPlan, setAddingPlan] = useState<number | null>(null);
  const { checkGenerationLimit, handleGenerationResponse } = usePlan();

  const opportunities = ideas.filter((i: any) => !i.dismissed).slice(0, 3);

  async function generate() {
    if (!user) return;
    if (!(await checkGenerationLimit())) return;
    setLoadingGen(true);
    try {
      const recentPosts = socialPosts.filter((p: any) => p.status === "published").slice(0, 10);
      const recentEmails = emailSends.filter((e: any) => e.status === "sent").slice(0, 5);
      const activeChannels = Array.from(new Set(socialPosts.flatMap((p: any) => p.platforms ?? [])));
      const { data, error } = await supabase.functions.invoke("generate-calendar-ideas", {
        body: { strategy, recentPosts, recentEmails, activeChannels },
      });
      if (handleGenerationResponse(data, error)) return;
      if (error) throw error;
      if ((data as any)?.error) throw new Error(String((data as any).error));
      const newIdeas = (data as any)?.ideas ?? [];
      // Persist
      if (newIdeas.length > 0) {
        const { error: insErr } = await supabase.from("calendar_ideas").insert(newIdeas.map((it: any) => ({
          user_id: user.id,
          ...(brandId ? { brand_id: brandId } : {}),
          idea_text: it.title,
          idea_type: it.type ?? "opportunity",
          channel: it.channel ?? null,
          metadata: { insight: it.insight, action: it.action },
        })));
        if (insErr) throw insErr;
      }
      void refresh();
      toast.success("Fresh ideas generated");
    } catch (e: any) {
      toast.error(aiErrorMessage("generic", e));
    } finally {
      setLoadingGen(false);
    }
  }

  async function dismiss(id: string) {
    if (!user) return;
    const { error } = await supabase.from("calendar_ideas").update({ dismissed: true }).eq("id", id).eq("user_id", user.id);
    if (error) { toast.error("Could not dismiss — try again."); return; }
    void refresh();
  }

  async function addExpansionToPlan(idx: number, item: { title: string; body: string; tag: string }) {
    if (!user) return;
    setAddingPlan(idx);
    try {
      await supabase.from("calendar_ideas").insert({
        user_id: user.id,
        ...(brandId ? { brand_id: brandId } : {}),
        idea_text: item.title,
        idea_type: "expansion",
        channel: "content",
        metadata: { insight: item.body, tag: item.tag, planned: true },
      });
      void refresh();
      toast.success(`"${item.title}" added to your Growth Ideas.`);
    } catch {
      toast.error("Could not save — try again.");
    } finally {
      setAddingPlan(null);
    }
  }

  // Auto-generate first time if empty
  useEffect(() => {
    if (!user || ideas === null) return;
    // Only first load — skip auto to avoid extra cost
  }, [user, ideas]);

  // Section 2 — content gaps
  const gaps = useMemo(() => {
    const g: any[] = [];
    asArray<string>(strategy?.content_pillars).forEach((pillarRaw: any) => {
      const pillar = typeof pillarRaw === "string" ? pillarRaw : (pillarRaw?.name ?? pillarRaw?.title ?? "");
      if (!pillar) return;
      const has = socialPosts.some((p: any) => p.pillar === pillar && isThisMonth(p.published_at ?? p.scheduled_at));
      if (!has) g.push({ type: "pillar_gap", title: `"${pillar}" hasn't been covered this month`, action: "Create post", channel: "linkedin" });
    });
    if (!emailSends.some((e: any) => isThisWeek(e.sent_at))) {
      g.push({ type: "email_gap", title: "No newsletter sent this week", action: "Write email", channel: "email" });
    }
    const next7 = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(); d.setDate(d.getDate() + i + 1); return d.toISOString().slice(0, 10);
    });
    const scheduled = new Set(socialPosts.filter((p: any) => p.status === "scheduled" && p.scheduled_at).map((p: any) => p.scheduled_at.slice(0, 10)));
    const empty = next7.filter(d => !scheduled.has(d));
    if (empty.length > 3) {
      g.push({ type: "schedule_gap", title: `${empty.length} empty days next week`, action: "Fill schedule", channel: "linkedin" });
    }
    return g;
  }, [strategy, socialPosts, emailSends]);

  // Section 3 — expansion
  const methodology = strategy?.methodology ?? "your methodology";
  const expansion = [
    { icon: Mail, title: "LinkedIn Newsletter", body: "Your LinkedIn posts are your strongest channel. A LinkedIn newsletter lets your followers subscribe for direct delivery — no algorithm needed.", tag: "Low effort · High reach" },
    { icon: BookOpen, title: "Lead magnet", body: `Turn ${methodology} into a free guide. Offer it as a content upgrade to grow your email list.`, tag: "Medium effort · High impact" },
    { icon: Mic, title: "Podcast pitching", body: "Your positioning is strong enough to pitch podcasts. One appearance can generate 10x more leads than a month of posts.", tag: "Medium effort · Authority building" },
    { icon: Sparkles, title: "Speaking & events", body: "Your themes align with industry conferences. Submit a speaker application to 3 events this quarter.", tag: "Low effort · High credibility" },
  ];

  function actionRoute(channel: string, prompt?: string) {
    if (channel === "email") return "/app/email";
    const params = new URLSearchParams();
    if (prompt) {
      params.set("prompt", prompt);
      params.set("autoGenerate", "true");
    }
    const platformSlug = channel === "linkedin" ? "linkedin"
      : channel === "instagram" ? "instagram"
      : channel === "facebook" ? "facebook"
      : channel === "twitter" || channel === "x" ? "x"
      : "linkedin";
    params.set("platform", platformSlug);
    return `/app/content?${params.toString()}`;
  }

  return (
    <div className="space-y-8">
      {/* Section 1 */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="font-display text-xl">This week's opportunities</h2>
            <p className="text-sm text-muted-foreground">MOXIEMO-generated ideas based on your strategy and recent activity.</p>
          </div>
          <Button variant="outline" size="sm" onClick={generate} disabled={loadingGen}>
            <RefreshCw className={`w-3 h-3 ${loadingGen ? "animate-spin" : ""}`} />
            {opportunities.length === 0 ? "Generate" : "Refresh"}
          </Button>
        </div>
        {loadingGen ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-44" />)}
          </div>
        ) : opportunities.length === 0 ? (
          <Card className="p-6 border-dashed border-border text-center">
            <Sparkles className="w-8 h-8 text-accent mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">Click "Generate" to get 3 fresh marketing opportunities.</p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {opportunities.map((o: any) => (
              <Card key={o.id} className="p-4 shadow-soft border-border flex flex-col">
                <div className="flex items-start justify-between mb-2">
                  <Badge variant="outline" className="text-[10px]">{o.idea_type}</Badge>
                  <button onClick={() => dismiss(o.id)} className="text-muted-foreground hover:text-foreground"><X className="w-3 h-3" /></button>
                </div>
                <div className="font-medium text-sm mb-2">{o.idea_text}</div>
                <div className="text-xs text-muted-foreground mb-3 flex-1">{o.metadata?.insight}</div>
                <Button size="sm" onClick={() => navigate(actionRoute(o.channel ?? "linkedin", [o.idea_text, o.metadata?.insight].filter(Boolean).join("\n\n")))}>
                  {o.metadata?.action ?? "Create this"} <ArrowRight className="w-3 h-3" />
                </Button>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Section 2 */}
      <section>
        <h2 className="font-display text-xl mb-3">Content gaps</h2>
        {gaps.length === 0 ? (
          <Card className="p-4 border-border text-sm text-muted-foreground">No gaps detected — you're on track.</Card>
        ) : (
          <div className="space-y-2">
            {gaps.map((g, i) => (
              <Card key={i} className="p-3 shadow-soft border-border flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <div className="text-sm truncate">{g.title}</div>
                </div>
                <Button size="sm" variant="outline" onClick={() => navigate(actionRoute(g.channel, g.title))}>
                  {g.action}
                </Button>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Section 3 */}
      <section>
        <h2 className="font-display text-xl mb-3">Expansion ideas</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {expansion.map((e, i) => {
            const Icon = e.icon;
            return (
              <Card key={i} className="p-4 shadow-soft border-border">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-md bg-accent-soft flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-accent" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-sm mb-1">{e.title}</div>
                    <div className="text-xs text-muted-foreground mb-2">{e.body}</div>
                    <Badge variant="outline" className="text-[10px] mb-3">{e.tag}</Badge>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" disabled={addingPlan === i} onClick={() => addExpansionToPlan(i, e)}>
                        <Lightbulb className="w-3 h-3" />
                        {addingPlan === i ? "Saving…" : "Add to plan"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => navigate(actionRoute("linkedin", e.title))}>
                        <ArrowRight className="w-3 h-3" /> Create content
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}
