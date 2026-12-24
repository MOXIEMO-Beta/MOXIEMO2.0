import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useBrand } from "@/hooks/useBrand";
import { usePlan } from "@/hooks/usePlan";
import { aiErrorMessage } from "@/lib/aiErrors";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { ExecutionBrief } from "@/components/content/ExecutionBrief";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectGroup,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Linkedin,
  Facebook,
  Instagram,
  Loader2,
  Sparkles,
  Send,
  Pencil,
  Trash2,
  ArrowRight,
  ArrowUp,
  FileText,
  Mail,
  Newspaper,
  Copy as CopyIcon,
  Check,
  RotateCcw,
  Video,
  Mic,
  Upload,
  X,
  Wand2,
  Megaphone,
  CalendarClock,
  UserCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { Link, useSearchParams } from "react-router-dom";
import RichTextEditor from "@/components/email/RichTextEditor";
import LibraryAssetsDrawer from "@/components/social/LibraryAssetsDrawer";
import ContentCalendarTab from "@/components/content/ContentCalendarTab";

type ContentItem = {
  id: string;
  user_id: string;
  platform: string | null;
  content_type: string | null;
  topic: string | null;
  body: string | null;
  status: "draft" | "queued" | "scheduled" | "published";
  scheduled_for: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  image_url?: string | null;
  link_url?: string | null;
  source_filename?: string | null;
};

const PLATFORMS = [
  { value: "LinkedIn Post", icon: Linkedin, limit: 3000 },
  { value: "Instagram Caption", icon: Instagram, limit: 2200 },
  { value: "Facebook Post", icon: Facebook, limit: 63206 },

  { value: "Newsletter Section", icon: Mail, limit: null },
  { value: "Long-Form Article", icon: Newspaper, limit: null },
  { value: "Standalone Newsletter (full)", icon: Mail, limit: null },
  { value: "Short-Form Video Script", icon: Video, limit: null },
  { value: "Long-Form Video Script", icon: Video, limit: null },
  { value: "Podcast Script", icon: Mic, limit: null },
  { value: "Meta Ads", icon: Megaphone, limit: null },
  { value: "Google Ads", icon: Megaphone, limit: null },
  { value: "Profile Bio", icon: UserCircle2, limit: null },
];

const CONTENT_TYPES = [
  "My take / Opinion",
  "Educational",
  "Client story / Case study",
  "Trending topic / News reaction",
  "Behind the scenes",
  "Personal story",
  "Promotional",
];

const SHORT_VIDEO_TYPES = [
  "Direct to Camera",
  "Talking Head with B-Roll Notes",
  "Listicle / Tips Format",
];

const LONG_VIDEO_TYPES = [
  "Educational / How-To",
  "Opinion / My Take",
  "Story-Driven",
  "Interview Style (with suggested questions)",
];

const PODCAST_TYPES = [
  "Full Episode Script",
  "Episode Outline",
  "Interview Questions / Guest Prep",
  "Episode Intro and Outro",
  "Show Notes",
];

const META_ADS_TYPES = [
  "Full Ad Set",
  "Primary Text",
  "Headline Variations",
  "Retargeting Ad",
  "Lead Gen Ad",
];

const GOOGLE_ADS_TYPES = [
  "Search Ad",
  "Responsive Display Ad",
  "YouTube Bumper Script (6 sec)",
  "YouTube Pre-Roll Script (15 sec)",
  "Ad Variations",
];

const PROFILE_BIO_TYPES = [
  "LinkedIn Headline",
  "LinkedIn About Section",
  "Instagram Bio",
];

const SCRIPT_PLATFORMS = new Set(["Short-Form Video Script", "Long-Form Video Script", "Podcast Script"]);
const PODCAST_PLATFORMS = new Set(["Podcast Script"]);
const AD_PLATFORMS = new Set(["Meta Ads", "Google Ads"]);
const PROFILE_BIO_PLATFORMS = new Set(["Profile Bio"]);

function contentTypeOptionsFor(platform: string): string[] {
  if (platform === "Short-Form Video Script") return SHORT_VIDEO_TYPES;
  if (platform === "Long-Form Video Script") return LONG_VIDEO_TYPES;
  if (platform === "Podcast Script") return PODCAST_TYPES;
  if (platform === "Meta Ads") return META_ADS_TYPES;
  if (platform === "Google Ads") return GOOGLE_ADS_TYPES;
  if (platform === "Profile Bio") return PROFILE_BIO_TYPES;
  return CONTENT_TYPES;
}

const RICH_PLATFORMS = new Set([
  "Newsletter Section",
  "Long-Form Article",
  "Standalone Newsletter (full)",
]);

function platformIcon(platform: string | null) {
  const p = PLATFORMS.find((x) => x.value === platform);
  const Icon = p?.icon ?? FileText;
  return <Icon className="h-5 w-5 text-foreground" />;
}

function platformLimit(platform: string | null): number | null {
  return PLATFORMS.find((p) => p.value === platform)?.limit ?? null;
}

function toLocalInputValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const tz = d.getTimezoneOffset();
  const local = new Date(d.getTime() - tz * 60000);
  return local.toISOString().slice(0, 16);
}

function htmlToPlain(s: string): string {
  if (!s) return "";
  if (!/<[a-z][\s\S]*>/i.test(s)) return s;
  const div = document.createElement("div");
  div.innerHTML = s;
  return (div.textContent || div.innerText || "").trim();
}

function firstName(full: string | null | undefined): string {
  if (!full) return "";
  return full.trim().split(/\s+/)[0] || "";
}

function PillarChips({
  pillars,
  activePillar,
  onToggle,
}: {
  pillars: string[];
  activePillar: string | null;
  onToggle: (p: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {pillars.map((p) => {
        const active = activePillar === p;
        return (
          <button
            key={p}
            type="button"
            onClick={() => onToggle(p)}
            className="text-xs font-medium rounded-full border transition-colors"
            style={{
              padding: "6px 14px",
              fontSize: 12,
              background: active ? "#E85A46" : "#FFFFFF",
              color: active ? "#FFFFFF" : "#E85A46",
              borderColor: "#E85A46",
            }}
          >
            {p}
          </button>
        );
      })}
    </div>
  );
}

export default function Content() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { brandId } = useBrand();
  const { checkGenerationLimit, incrementUsage, handleGenerationResponse } = usePlan();
  const [searchParams, setSearchParams] = useSearchParams();
  const [strategy, setStrategy] = useState<any>(null);
  const [profile, setProfile] = useState<{ full_name: string | null; business_name: string | null; email: string | null } | null>(null);
  const [items, setItems] = useState<ContentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [campaignContext, setCampaignContext] = useState<any | null>(null);
  const [slotContext, setSlotContext] = useState<{ scheduled_date: string | null; pillar: string | null } | null>(null);

  // Generate state
  const [topic, setTopic] = useState("");
  const [platform, setPlatform] = useState(PLATFORMS[0].value);
  const [contentType, setContentType] = useState(CONTENT_TYPES[0]);
  const [activePillar, setActivePillar] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState("");
  const [originalGenerated, setOriginalGenerated] = useState("");
  const [lockedMeta, setLockedMeta] = useState<{ platform: string; contentType: string } | null>(null);
  const [refineText, setRefineText] = useState("");
  const [refining, setRefining] = useState(false);

  const [copyState, setCopyState] = useState(false);
  const [savedState, setSavedState] = useState(false);
  const [queuedState, setQueuedState] = useState(false);
  const autoGeneratePending = useRef(false);
  const [queueConfirmOpen, setQueueConfirmOpen] = useState(false);

  function handleQueueClick() {
    if (sessionStorage.getItem("contentQueueConfirmSkip") === "1") {
      void saveItem("queued");
      return;
    }
    setQueueConfirmOpen(true);
  }

  function handleQueueAnyway() {
    sessionStorage.setItem("contentQueueConfirmSkip", "1");
    setQueueConfirmOpen(false);
    void saveItem("queued");
  }

  function handleSaveToDraftsInstead() {
    setQueueConfirmOpen(false);
    void saveItem("draft");
  }
  const [savingAction, setSavingAction] = useState(false);
  const [dotCount, setDotCount] = useState(1);

  const [deleteId, setDeleteId] = useState<string | null>(null);
  const outputRef = useRef<HTMLDivElement | null>(null);
  const generateFormRef = useRef<HTMLDivElement | null>(null);
  const [campaignBriefBanner, setCampaignBriefBanner] = useState(false);
  const [pendingPillar, setPendingPillar] = useState<string | null>(null);

  // Pre-fill from URL params (e.g. when navigating from a campaign slot)
  useEffect(() => {
    const qpPlatform = searchParams.get("platform");
    const qpCampaign = searchParams.get("campaign");
    const qpCampaignId = searchParams.get("campaignId");
    const qpDate = searchParams.get("date");
    const qpPrompt = searchParams.get("prompt");
    const qpPillar = searchParams.get("pillar");
    const qpTheme = searchParams.get("theme");
    const qpContentType = searchParams.get("contentType");
    const qpRewriteBody = searchParams.get("rewrite_body");
    const qpTopic = searchParams.get("topic");
    const qpAutoGenerate = searchParams.get("autoGenerate") === "true";
    if (!qpPlatform && !qpCampaign && !qpCampaignId && !qpPrompt && !qpPillar && !qpTheme && !qpContentType && !qpRewriteBody) return;

    // Rewrite flow: pre-fill topic and show existing content as the base
    if (qpRewriteBody) {
      const decoded = decodeURIComponent(qpRewriteBody);
      setTopic(qpTopic || "Rewrite this post");
      setGenerated(decoded);
      setOriginalGenerated(decoded);
      if (qpPlatform) {
        const PLATFORM_ALIASES2: Record<string, string> = {
          linkedin: "LinkedIn Post", instagram: "Instagram Caption",
          email: "Newsletter Section", newsletter: "Newsletter Section", facebook: "Facebook Post",
        };
        const mapped = PLATFORM_ALIASES2[qpPlatform.toLowerCase()] ?? qpPlatform;
        setPlatform(mapped);
        setLockedMeta({ platform: mapped, contentType: "My take / Opinion" });
      }
      setTab("generate");
      setTimeout(() => outputRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    }

    // Map short platform slugs (linkedin/instagram/email/etc.) to dropdown values
    const PLATFORM_ALIASES: Record<string, string> = {
      linkedin: "LinkedIn Post",
      instagram: "Instagram Caption",
      email: "Newsletter Section",
      newsletter: "Newsletter Section",
      facebook: "Facebook Post",
    };
    if (qpPlatform) {
      const mapped =
        PLATFORM_ALIASES[qpPlatform.toLowerCase()] ??
        (PLATFORMS.some((p) => p.value === qpPlatform) ? qpPlatform : null);
      if (mapped) setPlatform(mapped);
    }
    if (qpPrompt) {
      setTopic(qpPrompt);
      if (qpAutoGenerate) {
        autoGeneratePending.current = true;
        setTab("generate");
      }
    }
    if (qpContentType) {
      setContentType(qpContentType);
    }
    if (qpPillar) {
      // Defer chip selection until pillars load; fuzzy match in a later effect.
      setPendingPillar(qpPillar);
    }
    if (qpCampaign) {
      const dateNote = qpDate ? ` running around ${qpDate}` : "";
      const note = `This content is for the ${qpCampaign} campaign${dateNote}. Generate accordingly.`;
      setTopic((prev) => (prev ? prev : note));
    }
    setSlotContext({ scheduled_date: qpDate, pillar: qpPillar ?? null });
    if (qpCampaignId) {
      (async () => {
        const { data } = await supabase
          .from("campaigns")
          .select("id, name, goals, theme, start_date, end_date, channels, content_plan")
          .eq("id", qpCampaignId)
          .maybeSingle();
        if (data) setCampaignContext(data);
      })();
    }
    const hasCampaignContext = !!(qpPrompt || qpCampaign || qpCampaignId || qpPillar || qpTheme);
    if (hasCampaignContext) {
      setCampaignBriefBanner(true);
      setTimeout(
        () => generateFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
        120,
      );
    }
    // Clear params so they don't re-apply on refresh
    setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!generating) return;
    const i = setInterval(() => setDotCount((c) => (c % 3) + 1), 400);
    return () => clearInterval(i);
  }, [generating]);

  // Auto-generate when arriving from Growth Ideas with ?autoGenerate=true
  // Wait until strategy (with positioning) and topic are both ready.
  useEffect(() => {
    if (!autoGeneratePending.current) return;
    if (!strategy?.positioning_statement || !topic.trim()) return;
    autoGeneratePending.current = false;
    void handleGenerate();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strategy, topic]);

  useEffect(() => {
    if (!user) return;
    setStrategy(null);
    setItems([]);
    setProfile(null);
    let cancelled = false;
    async function fetchAll(silent = false) {
      if (!silent) setLoading(true);
      const stratQ = supabase
        .from("strategies")
        .select("id, positioning_statement, ideal_client, pain_point, transformation, voice_attributes, anti_positioning, methodology, primary_channel, content_pillars, enhanced_foundation");
      const itemsQ = supabase.from("content_items").select("*");
      const [stratRes, itemsRes, profileRes] = await Promise.all([
        (brandId ? stratQ.eq("brand_id", brandId) : stratQ.eq("user_id", user.id)).maybeSingle(),
        (brandId ? itemsQ.eq("brand_id", brandId) : itemsQ.eq("user_id", user.id)).order("created_at", { ascending: false }).limit(500),
        supabase
          .from("profiles")
          .select("full_name, business_name, email")
          .eq("id", user.id)
          .maybeSingle(),
      ]);
      if (cancelled) return;
      setStrategy(stratRes.data ?? null);
      setItems((itemsRes.data ?? []) as ContentItem[]);
      setProfile((profileRes.data as any) ?? null);
      if (!silent) setLoading(false);
    }
    fetchAll();

    function onVisible() {
      if (!document.hidden) fetchAll(true);
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user, brandId]);

  const drafts = useMemo(() => items.filter((i) => ["draft", "published", "queued", "scheduled", "publishing"].includes(i.status)), [items]);

  const pillars: string[] = useMemo(() => {
    const raw = strategy?.content_pillars;
    if (!raw) return [];
    if (Array.isArray(raw)) {
      return raw
        .map((p: any) => (typeof p === "string" ? p : p?.name ?? p?.title ?? ""))
        .filter(Boolean)
        .slice(0, 5);
    }
    return [];
  }, [strategy]);

  // Fuzzy-match a pillar passed via URL against the loaded chip labels.
  useEffect(() => {
    if (!pendingPillar || pillars.length === 0) return;
    const needle = pendingPillar.trim().toLowerCase();
    const match = pillars.find((p) => {
      const hay = p.trim().toLowerCase();
      return hay === needle || hay.includes(needle) || needle.includes(hay);
    });
    if (match) setActivePillar(match);
    setPendingPillar(null);
  }, [pendingPillar, pillars]);

  const fname = firstName(profile?.full_name);
  const greeting = fname
    ? `What would you like to write today, ${fname}?`
    : "What would you like to write today?";

  const [tab, setTab] = useState<string>("calendar");

  async function runGeneration(opts: { topic: string; platform: string; contentType: string; pillar: string | null }) {
    const augmentedTopic = opts.pillar
      ? `${opts.topic}\n\n[Angle this through my content pillar: ${opts.pillar}]`
      : opts.topic;
    const { data, error } = await supabase.functions.invoke("generate-content", {
      body: {
        topic: augmentedTopic,
        platform: opts.platform,
        contentType: opts.contentType,
        strategy,
        campaign: campaignContext,
        slot: { scheduled_date: slotContext?.scheduled_date ?? null, pillar: opts.pillar },
      },
    });
    if (handleGenerationResponse(data, error)) {
      throw new Error("limit_reached");
    }
    if (error) throw error;
    if ((data as any)?.error) throw new Error((data as any).error);
    return ((data as any).body ?? "") as string;
  }

  async function handleGenerate() {
    if (!topic.trim()) {
      toast.error("Add an idea first");
      return;
    }
    const missingStrategy =
      !strategy?.positioning_statement ||
      !(Array.isArray(strategy?.voice_attributes) ? strategy.voice_attributes.length : strategy?.voice_attributes);
    if (missingStrategy) {
      toast.error("Complete your Brand Strategy first", {
        description: "MOXIE needs your positioning and voice to generate content that sounds like you.",
      });
      return;
    }
    if (!(await checkGenerationLimit())) return;
    setGenerating(true);
    try {
      const body = await runGeneration({ topic, platform, contentType, pillar: activePillar });
      setGenerated(body);
      setOriginalGenerated(body);
      setLockedMeta({ platform, contentType });
      setRefineText("");
      setTimeout(() => outputRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
    } catch (e: any) {
      if (e?.message !== "limit_reached") {
        toast.error(aiErrorMessage("content", e));
      }
    } finally {
      setGenerating(false);
    }
  }

  async function handleRegenerate() {
    if (!lockedMeta) return;
    if (!(await checkGenerationLimit())) return;
    setGenerating(true);
    try {
      const body = await runGeneration({ topic, platform: lockedMeta.platform, contentType: lockedMeta.contentType, pillar: activePillar });
      setGenerated(body);
      setOriginalGenerated(body);
      setRefineText("");
    } catch (e: any) {
      if (e?.message !== "limit_reached") {
        toast.error(aiErrorMessage("content", e));
      }
    } finally {
      setGenerating(false);
    }
  }

  async function handleRefine() {
    const instruction = refineText.trim();
    if (!instruction || !generated.trim() || !lockedMeta) return;
    if (!(await checkGenerationLimit())) return;
    setRefining(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-content", {
        body: {
          mode: "refine",
          existing: generated,
          instruction,
          platform: lockedMeta.platform,
          contentType: lockedMeta.contentType,
          strategy,
        },
      });
      if (handleGenerationResponse(data, error)) return;
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      const body = ((data as any).body ?? "") as string;
      if (body) setGenerated(body);
      setRefineText("");
    } catch (e: any) {
      toast.error(aiErrorMessage("content", e));
    } finally {
      setRefining(false);
    }
  }

  async function saveItem(status: "draft" | "queued") {
    if (!user || !generated.trim() || !lockedMeta) return;
    setSavingAction(true);
    try {
      const { data, error } = await supabase
        .from("content_items")
        .insert({
          user_id: user.id,
          ...(brandId ? { brand_id: brandId } : {}),
          platform: lockedMeta.platform,
          content_type: lockedMeta.contentType,
          topic,
          body: generated,
          status,
        })
        .select()
        .single();
      if (error) throw error;
      setItems((prev) => [data as ContentItem, ...prev]);

      // Mirror queued items into social_posts so they appear in Social queue & Analytics
      if (status === "queued") {
        const rawPlatform = (lockedMeta.platform ?? "").toLowerCase();
        const targetPlatform = rawPlatform.includes("linkedin") ? "linkedin"
          : rawPlatform.includes("instagram") ? "instagram"
          : rawPlatform.includes("facebook") ? "facebook"
          : rawPlatform.includes("twitter") || rawPlatform === "x" ? "twitter"
          : null;
        if (targetPlatform) {
          await supabase.from("social_posts").upsert({
            user_id: user.id,
            ...(brandId ? { brand_id: brandId } : {}),
            platforms: [targetPlatform],
            content_by_platform: { [targetPlatform]: htmlToPlain(generated).trim() },
            status: "pending_approval",
            topic: topic || null,
            source: "content",
            source_content_item_id: (data as ContentItem).id,
          }, { onConflict: "source_content_item_id" });
        }
      }

      if (status === "draft") {
        setSavedState(true);
        setTimeout(() => setSavedState(false), 2000);
      } else {
        setQueuedState(true);
        setTimeout(() => setQueuedState(false), 2000);
        toast.success("Added to Social queue", {
          description: "Review and publish it from Social.",
          action: { label: "Go to Social", onClick: () => navigate("/app/social") },
        });
      }
    } catch (e: any) {
      toast.error("Couldn't save", { description: (e as Error)?.message ?? "Try again." });
    } finally {
      setSavingAction(false);
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(htmlToPlain(generated));
      setCopyState(true);
      setTimeout(() => setCopyState(false), 2000);
    } catch (e) {
      toast.error("Couldn't copy");
    }
  }

  async function patchItem(id: string, patch: Partial<ContentItem>) {
    const prev = items;
    setItems((cur) => cur.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    const { error } = await supabase.from("content_items").update(patch).eq("id", id);
    if (error) {
      setItems(prev);
      toast.error("Couldn't update", { description: error.message });
      return;
    }
    // Mirror to social_posts when queued or scheduled
    if (patch.status === "queued" || patch.status === "scheduled") {
      const item = items.find((it) => it.id === id);
      if (item) {
        const rawPlatform = (item.platform ?? "").toLowerCase();
        const targetPlatform = rawPlatform.includes("linkedin") ? "linkedin"
          : rawPlatform.includes("instagram") ? "instagram"
          : rawPlatform.includes("facebook") ? "facebook"
          : rawPlatform.includes("twitter") || rawPlatform === "x" ? "twitter"
          : null;
        if (targetPlatform) {
          await supabase.from("social_posts").upsert(
            {
              user_id: user!.id,
              ...(brandId ? { brand_id: brandId } : {}),
              platforms: [targetPlatform],
              content_by_platform: { [targetPlatform]: htmlToPlain(item.body ?? "").trim() },
              status: patch.status === "scheduled" ? "scheduled" : "pending_approval",
              scheduled_at: patch.status === "scheduled" ? (patch.scheduled_for ?? null) : null,
              topic: item.topic || null,
              source: "content",
              source_content_item_id: id,
            },
            { onConflict: "source_content_item_id" },
          );
          toast.success(patch.status === "scheduled" ? "Scheduled in Social queue" : "Added to Social queue", {
            action: { label: "Go to Social", onClick: () => navigate("/app/social") },
          });
        }
      }
    }
  }

  async function deleteItem(id: string) {
    setDeleteId(null);
    const prev = items;
    setItems((cur) => cur.filter((it) => it.id !== id));
    const { error } = await supabase.from("content_items").delete().eq("id", id);
    if (error) {
      setItems(prev);
      toast.error("Couldn't delete", { description: error.message });
    } else {
      toast.success("Deleted");
    }
  }

  async function handlePublishNow(it: ContentItem, setPublishing?: (v: boolean) => void) {
    if (!user) return;
    setPublishing?.(true);
    const rawPlatform = (it.platform ?? "").toLowerCase();
    const targetPlatform = rawPlatform.includes("linkedin")
      ? "linkedin"
      : rawPlatform.includes("facebook")
      ? "facebook"
      : rawPlatform.includes("instagram")
      ? "instagram"
      : rawPlatform.includes("twitter") || rawPlatform === "x"
      ? "twitter"
      : rawPlatform;

    const { data: conns } = await supabase.from("social_connections").select("platform").eq("user_id", user.id);
    const isConnected = (conns ?? []).some(
      (c) => (c.platform ?? "").toLowerCase() === targetPlatform,
    );

    if (!isConnected) {
      setPublishing?.(false);
      const platformName = targetPlatform.charAt(0).toUpperCase() + targetPlatform.slice(1);
      toast.error(`Connect ${platformName} in Settings to publish directly`, {
        action: {
          label: "Settings",
          onClick: () => navigate("/app/settings"),
        },
      });
      return;
    }

    try {
      let content = htmlToPlain(it.body ?? "").trim();
      if (it.link_url) {
        content = `${content}\n\n${it.link_url}`.trim();
      }
      if (!content) throw new Error("Post is empty");
      const { data, error } = await supabase.functions.invoke("publish-social-post", {
        body: {
          user_id: user.id,
          post_id: it.id,
          platform: targetPlatform,
          content,
          image_url: it.image_url ?? undefined,
        },
      });
      if (error) throw error;
      if (data?.error === "multiple_destinations_available") {
        const platformName = targetPlatform.charAt(0).toUpperCase() + targetPlatform.slice(1);
        toast.error(`Multiple ${platformName} destinations found`, {
          description: "Open the Social Queue to choose a destination before publishing.",
        });
        return;
      }
      if (data?.error) throw new Error(data.error);
      const isPending = data?.pending === true;
      const now = new Date().toISOString();
      await patchItem(it.id, {
        status: isPending ? "publishing" : "published",
        published_at: isPending ? null : now,
      });

      // Upsert into social_posts so Analytics & Social queue track this publish
      const plainContent = htmlToPlain(it.body ?? "").trim();
      const platformPostId = data?.platform_post_id ?? data?.post_id ?? data?.id ?? null;
      await supabase.from("social_posts").upsert(
        {
          user_id: user.id,
          ...(brandId ? { brand_id: brandId } : {}),
          platforms: [targetPlatform],
          content_by_platform: { [targetPlatform]: plainContent },
          status: isPending ? "publishing" : "published",
          published_at: isPending ? null : now,
          topic: it.topic ?? null,
          source: "content",
          source_content_item_id: it.id,
          ...(platformPostId ? { platform_post_ids: { [targetPlatform]: platformPostId } } : {}),
        },
        { onConflict: "source_content_item_id" }
      );

      toast.success(isPending ? "Sending to LinkedIn…" : "Published to LinkedIn.");
    } catch (err) {
      toast.error("Publish failed", { description: (err as Error).message });
    } finally {
      setPublishing?.(false);
    }
  }

  const isRich = lockedMeta && RICH_PLATFORMS.has(lockedMeta.platform);
  const isScript = !!lockedMeta && SCRIPT_PLATFORMS.has(lockedMeta.platform);
  const isPodcast = !!lockedMeta && PODCAST_PLATFORMS.has(lockedMeta.platform);
  const isAd = !!lockedMeta && AD_PLATFORMS.has(lockedMeta.platform);
  const isProfileBio = !!lockedMeta && PROFILE_BIO_PLATFORMS.has(lockedMeta.platform);
  const charCount = useMemo(() => htmlToPlain(generated).length, [generated]);
  const wordCount = useMemo(() => {
    const t = htmlToPlain(generated).trim();
    return t ? t.split(/\s+/).length : 0;
  }, [generated]);
  const speakingMinutes = Math.max(1, Math.round(wordCount / 140));
  const limit = lockedMeta ? platformLimit(lockedMeta.platform) : null;
  const nearLimit = limit !== null && charCount >= limit * 0.85;

  return (
    <div className="px-4 sm:px-6 lg:px-10 py-6 max-w-6xl mx-auto">
      <div className="mb-2">
        <h1 style={{ fontSize: 26, fontWeight: 700, color: "#0E0F10", lineHeight: 1.2, letterSpacing: "-0.3px", margin: 0 }}>
          {greeting}
        </h1>
        <p style={{ fontSize: 14, color: "#6B6860", marginTop: 6 }}>
          Bring the idea. MOXIEMO shapes it into content that sounds like you.
        </p>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList
          className="bg-transparent p-0 h-auto w-full rounded-none flex justify-start mb-6"
          style={{ borderBottom: "1px solid #ECEAE5", gap: 8, marginTop: 16 }}
        >
          {[
            { v: "calendar", label: "Content Calendar" },
            { v: "generate", label: "Generate" },
            { v: "drafts", label: `My Content${drafts.length > 0 ? ` (${drafts.length})` : ""}` },
            { v: "repurpose", label: "Repurpose" },
          ].map((t) => (
            <TabsTrigger
              key={t.v}
              value={t.v}
              className="rounded-none bg-transparent shadow-none data-[state=active]:bg-transparent data-[state=active]:shadow-none px-0"
              style={{
                padding: "10px 16px",
                marginBottom: -1,
                fontSize: 13,
                fontWeight: tab === t.v ? 600 : 400,
                color: tab === t.v ? "#0E0F10" : "#7A7875",
                borderBottom: tab === t.v ? "2px solid #E85A46" : "2px solid transparent",
              }}
            >
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {/* CONTENT CALENDAR */}
        <TabsContent value="calendar" className="space-y-6">
          <ContentCalendarTab
            strategy={strategy}
            loading={loading}
            onSaved={(newItem, status) => {
              setItems((prev) => [newItem, ...prev]);
              setTab("drafts");
            }}
            onStrategyUpdate={(fresh) => setStrategy(fresh)}
          />
        </TabsContent>

        {/* GENERATE */}
        <TabsContent value="generate" className="space-y-6">
          {!loading && (!strategy?.positioning_statement || !(Array.isArray(strategy?.voice_attributes) ? strategy.voice_attributes.length : strategy?.voice_attributes)) && (
            <Card className="p-4 border-dashed border-accent/40 bg-accent-soft/30 text-sm flex items-center justify-between gap-3">
              <span className="text-foreground">
                Complete your Brand Strategy first so MOXIE can generate content that actually sounds like you.
              </span>
              <Link to="/app/discovery" className="text-accent font-medium hover:underline shrink-0 inline-flex items-center gap-1">
                Go to Discovery <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Card>
          )}
          <div
            className={
              generated && lockedMeta
                ? "grid grid-cols-1 lg:grid-cols-[minmax(340px,40%)_1fr] gap-6 items-start"
                : "w-full"
            }
          >
          <Card
            ref={generateFormRef}
            className="space-y-5 shadow-none"
            style={{ border: "1px solid #ECEAE5", borderRadius: 14, padding: 24, background: "#FFFFFF" }}
          >
            {campaignBriefBanner && (
              <button
                type="button"
                onClick={() => setCampaignBriefBanner(false)}
                className="w-full text-left rounded-md border border-accent/40 bg-accent-soft/50 px-3 py-2 text-xs text-foreground hover:bg-accent-soft/70 transition-colors"
              >
                Generating from your campaign brief. Edit anything before generating.
              </button>
            )}
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", color: "#9A9896" }} className="uppercase mb-1">STEP 1 — WHAT'S THE IDEA?</div>
              <label className="block mb-1" style={{ fontSize: 15, fontWeight: 600, color: "#15171C" }}>
                {platform === "Profile Bio"
                  ? "Anything specific to include or emphasise? (optional)"
                  : "What's the idea?"}
              </label>
              <Textarea
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value);
                  if (campaignBriefBanner) setCampaignBriefBanner(false);
                }}
                placeholder={
                  platform === "Profile Bio"
                    ? "e.g. I just launched a new offer, I want to highlight my podcast, I'm pivoting my focus to X"
                    : "A take from an article you read, a client story, a hot opinion — bring anything. MOXIEMO shapes it into content that sounds like you."
                }
                rows={4}
                className="resize-y"
                style={{ minHeight: 100, border: "1px solid #ECEAE5", borderRadius: 8, padding: 12, fontSize: 13 }}
              />
              {platform !== "Profile Bio" && (
                <p style={{ fontSize: 11, color: "#9A9896", marginTop: 6 }}>
                  More context = stronger output. Aim for 2-3 sentences. The more specific and detailed your angle, the more MOXIEMO can match your voice.
                </p>
              )}
            </div>

            {pillars.length > 0 && (
              <div style={{ borderTop: "1px solid #ECEAE5", paddingTop: 16 }}>
                <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", color: "#9A9896" }} className="uppercase mb-2">STEP 2 — ANCHOR TO A CONTENT PILLAR →</div>
                <PillarChips
                  pillars={pillars}
                  activePillar={activePillar}
                  onToggle={(p) => setActivePillar(activePillar === p ? null : p)}
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4" style={{ borderTop: "1px solid #ECEAE5", paddingTop: 16 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", color: "#9A9896" }} className="uppercase mb-2">STEP 3 — PLATFORM</div>
                <Select
                  value={platform}
                  onValueChange={(v) => {
                    setPlatform(v);
                    const opts = contentTypeOptionsFor(v);
                    if (!opts.includes(contentType)) setContentType(opts[0]);
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(() => {
                      const available = new Set(PLATFORMS.map((p) => p.value));
                      const groups: { label: string; items: string[] }[] = [
                        { label: "Social", items: ["LinkedIn Post", "Instagram Caption", "Facebook Post"] },
                        { label: "Written", items: ["Newsletter Section", "Standalone Newsletter (full)", "Long-Form Article"] },
                        { label: "Video & Audio", items: ["Short-Form Video Script", "Long-Form Video Script", "Podcast Script"] },
                        { label: "Paid", items: ["Meta Ads", "Google Ads"] },
                        { label: "Profile", items: ["Profile Bio"] },
                      ];
                      const grouped = new Set(groups.flatMap((g) => g.items));
                      const leftover = PLATFORMS.map((p) => p.value).filter((v) => !grouped.has(v));
                      if (leftover.length) groups.push({ label: "Other", items: leftover });
                      return groups
                        .map((g) => ({ ...g, items: g.items.filter((i) => available.has(i)) }))
                        .filter((g) => g.items.length > 0)
                        .map((g, gi) => (
                          <SelectGroup
                            key={g.label}
                            className={
                              gi > 0
                                ? "border-t border-[rgba(21,23,28,0.10)] mt-1 pt-0"
                                : ""
                            }
                          >
                            <div
                              className="text-[10px] uppercase tracking-[0.08em] text-[rgba(21,23,28,0.40)] select-none px-3 pt-2 pb-1"
                            >
                              {g.label}
                            </div>
                            {g.items.map((v) => (
                              <SelectItem key={v} value={v}>{v}</SelectItem>
                            ))}
                          </SelectGroup>
                        ));
                    })()}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", color: "#9A9896" }} className="uppercase mb-2">STEP 4 — CONTENT TYPE</div>
                <Select value={contentType} onValueChange={setContentType}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {contentTypeOptionsFor(platform).map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button
              onClick={handleGenerate}
              disabled={generating}
              className="hover:opacity-90 w-full"
              style={{ background: "#E85A46", color: "#FFFFFF", height: 44, borderRadius: 8, fontSize: 14, fontWeight: 600, marginTop: 4 }}
            >
              {generating ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> MOXIEMO is writing{".".repeat(dotCount)}</>
              ) : (
                <><Sparkles className="mr-2 h-4 w-4" /> Generate with MOXIEMO</>
              )}
            </Button>
          </Card>

          <div>
          {generated && lockedMeta ? (
            <div ref={outputRef} className="space-y-3 animate-in slide-in-from-bottom-4 fade-in duration-300">
              {(campaignContext?.name || activePillar) && (
                <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
                  <Sparkles className="h-3 w-3 text-accent" />
                  <span className="font-medium text-foreground">Generated for:</span>
                  {campaignContext?.name && <span>{campaignContext.name}</span>}
                  <span>·</span>
                  <span>{lockedMeta.platform}</span>
                  {activePillar && (<><span>·</span><span>{activePillar}</span></>)}
                </div>
              )}

              <Card className="overflow-hidden shadow-none" style={{ border: "1px solid #ECEAE5", borderRadius: 14 }}>
                {/* Top bar */}
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border bg-muted/30">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-full bg-background border border-border">
                      {platformIcon(lockedMeta.platform)}
                      <span className="truncate">{lockedMeta.platform}</span>
                    </span>
                    <span className="text-[11px] font-medium px-2 py-1 rounded-full bg-background border border-border whitespace-nowrap">
                      {lockedMeta.contentType}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {!isProfileBio && (
                      <span className={`text-xs tabular-nums ${nearLimit ? "text-accent font-medium" : "text-muted-foreground"}`}>
                        {charCount.toLocaleString()}{limit ? ` / ${limit.toLocaleString()}` : ""}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={handleRegenerate}
                      disabled={generating}
                      className="text-xs text-accent font-medium hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      {generating ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                      Regenerate
                    </button>
                  </div>
                </div>

                {/* Content area */}
                {isRich ? (
                  <div className="bg-white">
                    <RichTextEditor
                      content={generated}
                      onChange={setGenerated}
                    />
                  </div>
                ) : isAd ? (
                  <div className="p-4">
                    <div className="text-[11px] uppercase tracking-[0.18em] text-accent font-medium mb-3">
                      Ad Copy
                    </div>
                    <AdCopyEditor value={generated} onChange={setGenerated} />
                  </div>
                ) : isProfileBio ? (
                  <div className="p-4">
                    <div className="text-[11px] uppercase tracking-[0.18em] text-accent font-medium mb-3">
                      Profile Bio · {lockedMeta.contentType}
                    </div>
                    <ProfileBioEditor value={generated} onChange={setGenerated} />
                  </div>
                ) : (
                  <div className="p-4">
                    {isScript && (
                      <div className="text-[11px] uppercase tracking-[0.18em] text-accent font-medium mb-2">
                        {isPodcast ? "Podcast Script" : "Video Script"}
                      </div>
                    )}
                    <Textarea
                      value={generated}
                      onChange={(e) => setGenerated(e.target.value)}
                      rows={14}
                      className={`resize-y min-h-[280px] text-sm leading-relaxed border-0 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 p-0 bg-transparent ${
                        isScript ? "font-mono whitespace-pre-wrap" : ""
                      }`}
                    />
                    {isScript && (
                      <div className="mt-2 text-[11px] text-muted-foreground">
                        ~{wordCount.toLocaleString()} words · approx. {speakingMinutes} {speakingMinutes === 1 ? "minute" : "minutes"} at speaking pace
                      </div>
                    )}
                    {limit !== null && charCount >= limit && (
                      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
                        <div className="flex-1 h-px bg-border" />
                        <span>{lockedMeta.platform.split(" ")[0]} limit · {limit.toLocaleString()}</span>
                        <div className="flex-1 h-px bg-border" />
                      </div>
                    )}
                  </div>
                )}

                {/* Action row */}
                <div className="flex flex-col sm:flex-row gap-2 px-4 py-3 border-t border-border">
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={handleCopy}
                    disabled={!generated.trim()}
                  >
                    {copyState ? <><Check className="mr-2 h-4 w-4" /> Copied!</> : <><CopyIcon className="mr-2 h-4 w-4" /> Copy</>}
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => saveItem("draft")}
                    disabled={savingAction || !generated.trim()}
                  >
                    {savedState ? <><Check className="mr-2 h-4 w-4" /> Saved to Drafts</> : "Save to Drafts"}
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={handleQueueClick}
                    disabled={savingAction || !generated.trim()}
                  >
                    {queuedState ? <><Check className="mr-2 h-4 w-4" /> Sent to Social</> : "Send to Social"}
                  </Button>
                </div>

                {queueConfirmOpen && (
                  <div className="mx-4 mb-3 rounded-md border border-border bg-muted/40 p-3 text-xs">
                    <p className="mb-2 text-foreground">
                      This will send your post to Social without an image or link. To add media or a URL first, save to Drafts.
                    </p>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={handleSaveToDraftsInstead} disabled={savingAction}>
                        Save to drafts instead
                      </Button>
                      <Button size="sm" className="bg-accent text-accent-foreground hover:bg-accent/90" onClick={handleQueueAnyway} disabled={savingAction}>
                        Send anyway
                      </Button>
                    </div>
                  </div>
                )}

                {/* Refine row */}
                <div className="px-4 py-3 border-t border-border bg-muted/20">
                  <div className="text-[11px] text-muted-foreground mb-1.5">
                    Not quite right? Tell MOXIEMO what to adjust →
                  </div>
                  <div className="relative">
                    <Input
                      value={refineText}
                      onChange={(e) => setRefineText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleRefine();
                        }
                      }}
                      disabled={refining}
                      placeholder="e.g. make it shorter, add a question at the end, make the hook punchier..."
                      className="h-9 pr-10 text-sm bg-background border-border"
                    />
                    <button
                      type="button"
                      onClick={handleRefine}
                      disabled={refining || !refineText.trim()}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 h-6 w-6 inline-flex items-center justify-center rounded-md text-accent hover:bg-accent-soft/40 disabled:opacity-40"
                      aria-label="Send refinement"
                    >
                      {refining ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </Card>
            </div>
          ) : null}
          </div>
          </div>
        </TabsContent>

        {/* DRAFTS */}
        <TabsContent value="drafts" className="space-y-3">
          {loading ? (
            <Skeleton className="h-24 w-full" />
          ) : drafts.length === 0 ? (
            <EmptyState
              emoji="📝"
              heading="No content yet"
              body="Generate content and save it as a draft to continue editing later."
              ctaLabel="Generate content →"
              onCta={() => setTab("generate")}
            />
          ) : (
            drafts.map((it) => (
              <Card key={it.id} className="p-5 border-border shadow-soft">
                <div className="flex items-start gap-4">
                  <div className="h-10 w-10 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                    {platformIcon(it.platform)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
                      <span className="px-1.5 py-0.5 rounded bg-muted">{it.platform ?? "—"}</span>
                      {it.content_type && <><span>•</span><span>{it.content_type}</span></>}
                    </div>
                    <div className="text-sm text-foreground line-clamp-2 mb-3">
                      {htmlToPlain(it.body ?? "").slice(0, 80)}{(htmlToPlain(it.body ?? "")).length > 80 ? "…" : ""}
                    </div>
                    <ExecutionBrief
                      className="mb-3"
                      input={{
                        topic: it.topic,
                        platform: it.platform,
                        strategy,
                      }}
                    />
                    <DraftEditor item={it} onPatch={patchItem} />
                    <DraftActions
                      item={it}
                      onPatch={patchItem}
                      onPublish={handlePublishNow}
                      onDelete={() => setDeleteId(it.id)}
                    />
                  </div>
                </div>
              </Card>
            ))
          )}
        </TabsContent>

        {/* REPURPOSE */}
        <TabsContent value="repurpose" className="space-y-6">
          <RepurposeTab
            userId={user?.id ?? null}
            strategy={strategy}
            onSavedToDrafts={(item) => setItems((prev) => [item, ...prev])}
          />
        </TabsContent>
      </Tabs>

      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this draft?</AlertDialogTitle>
            <AlertDialogDescription>This can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteId && deleteItem(deleteId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function StatusBadge({ status }: { status: ContentItem["status"] }) {
  const map: Record<ContentItem["status"], { label: string; cls: string }> = {
    draft: { label: "Draft", cls: "bg-muted text-foreground" },
    queued: { label: "Queued", cls: "bg-muted text-foreground" },
    scheduled: { label: "Scheduled", cls: "bg-accent-soft text-accent" },
    published: { label: "Published", cls: "bg-accent text-accent-foreground" },
  };
  const v = map[status];
  return (
    <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${v.cls}`}>{v.label}</span>
  );
}

function EmptyState({
  emoji,
  heading,
  body,
  ctaLabel,
  onCta,
}: {
  emoji?: string;
  heading: string;
  body: string;
  ctaLabel?: string;
  onCta?: () => void;
}) {
  return (
    <div
      className="text-center"
      style={{ border: "1px solid #ECEAE5", borderRadius: 14, padding: 56, background: "#FFFFFF", maxWidth: 700, margin: "0 auto" }}
    >
      {emoji && (
        <div style={{ fontSize: 32, marginBottom: 12, lineHeight: 1 }}>{emoji}</div>
      )}
      <div style={{ fontSize: 16, fontWeight: 600, color: "#0E0F10" }}>{heading}</div>
      <p style={{ fontSize: 13, color: "#9A9896", marginTop: 8, maxWidth: 460, marginLeft: "auto", marginRight: "auto" }}>
        {body}
      </p>
      {ctaLabel && onCta && (
        <button
          type="button"
          onClick={onCta}
          className="hover:opacity-90 transition-opacity"
          style={{
            marginTop: 20,
            padding: "11px 22px",
            borderRadius: 8,
            border: "none",
            color: "#FFFFFF",
            fontSize: 14,
            fontWeight: 600,
            background: "#E85A46",
            cursor: "pointer",
          }}
        >
          {ctaLabel}
        </button>
      )}
    </div>
  );
}

type AdBlock =
  | { kind: "field"; label: string; limit: number | null; value: string }
  | { kind: "header"; text: string }
  | { kind: "text"; text: string };

const AD_FIELD_RE = /^([A-Z][A-Z0-9 \/\-]*?)(?:\s*\(([^)]+)\))?:\s*(.*)$/;

function parseAdCopy(src: string): AdBlock[] {
  const lines = (src ?? "").split(/\r?\n/);
  const blocks: AdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trimEnd();
    if (!line.trim()) {
      i++;
      continue;
    }
    const m = line.match(AD_FIELD_RE);
    if (m) {
      const label = m[1].trim();
      const paren = m[2]?.trim() ?? "";
      const inline = (m[3] ?? "").trim();
      const limitMatch = paren.match(/(\d+)\s*(chars?|words?)/i);
      const limit = limitMatch ? parseInt(limitMatch[1], 10) : null;
      // Header detection: no value on this line AND no parenthetical limit
      if (!inline && !limit) {
        blocks.push({ kind: "header", text: label });
        i++;
        continue;
      }
      // Collect continuation lines until blank line or next label
      const parts: string[] = inline ? [inline] : [];
      let j = i + 1;
      while (j < lines.length) {
        const next = lines[j];
        if (!next.trim()) break;
        if (AD_FIELD_RE.test(next.trim())) break;
        parts.push(next.trim());
        j++;
      }
      blocks.push({ kind: "field", label, limit, value: parts.join(" ") });
      i = j;
      continue;
    }
    blocks.push({ kind: "text", text: line });
    i++;
  }
  return blocks;
}

function serializeAdCopy(blocks: AdBlock[]): string {
  const out: string[] = [];
  blocks.forEach((b, idx) => {
    const prev = blocks[idx - 1];
    if (idx > 0 && (b.kind !== "text" || prev?.kind !== "text")) out.push("");
    if (b.kind === "field") {
      const lim = b.limit ? ` (${b.limit} chars max)` : "";
      out.push(`${b.label}${lim}: ${b.value}`);
    } else if (b.kind === "header") {
      out.push(`${b.text}:`);
    } else {
      out.push(b.text);
    }
  });
  return out.join("\n");
}

function AdCopyEditor({
  value,
  onChange,
  greenWithinLimit = false,
}: {
  value: string;
  onChange: (next: string) => void;
  greenWithinLimit?: boolean;
}) {
  const blocks = useMemo(() => parseAdCopy(value), [value]);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const hasFields = blocks.some((b) => b.kind === "field");

  if (!hasFields) {
    return (
      <Textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={14}
        className="resize-y min-h-[280px] text-sm leading-relaxed border-0 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 p-0 bg-transparent font-mono whitespace-pre-wrap"
      />
    );
  }

  function updateField(idx: number, newVal: string) {
    const next = blocks.map((b, i) =>
      i === idx && b.kind === "field" ? { ...b, value: newVal } : b,
    );
    onChange(serializeAdCopy(next));
  }

  async function copyField(idx: number, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx((c) => (c === idx ? null : c)), 1500);
    } catch {
      toast.error("Couldn't copy");
    }
  }

  return (
    <div className="space-y-4">
      {blocks.map((b, idx) => {
        if (b.kind === "header") {
          return (
            <div
              key={idx}
              className="pt-2 text-xs font-semibold uppercase tracking-wider text-foreground"
            >
              {b.text}
            </div>
          );
        }
        if (b.kind === "text") {
          return (
            <p key={idx} className="text-xs text-muted-foreground">
              {b.text}
            </p>
          );
        }
        const len = b.value.length;
        const over = b.limit != null && len > b.limit;
        return (
          <div key={idx} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-foreground">
                {b.label}
              </label>
              <button
                type="button"
                onClick={() => copyField(idx, b.value)}
                className="text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                aria-label={`Copy ${b.label}`}
              >
                {copiedIdx === idx ? (
                  <>
                    <Check className="h-3 w-3" /> Copied
                  </>
                ) : (
                  <>
                    <CopyIcon className="h-3 w-3" /> Copy
                  </>
                )}
              </button>
            </div>
            <Textarea
              value={b.value}
              onChange={(e) => updateField(idx, e.target.value)}
              rows={b.limit && b.limit > 60 ? 3 : 1}
              className="resize-y text-sm leading-relaxed min-h-[36px] py-2"
            />
            {b.limit != null && (
              <div
                className={`text-[11px] tabular-nums ${
                  over
                    ? "text-accent font-medium"
                    : greenWithinLimit
                      ? "text-emerald-600 font-medium"
                      : "text-muted-foreground"
                }`}
              >
                {len} / {b.limit} characters{over ? " — over limit" : ""}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

const BIO_HEADER_RE = /^(OPTION\s+[A-Z]|ABOUT)\s*(?:\((\d+)\s*chars?\s*max\))?\s*:\s?/i;

type BioField = { label: string; limit: number | null; value: string };

function parseProfileBio(src: string): BioField[] {
  const lines = (src ?? "").split(/\r?\n/);
  const out: BioField[] = [];
  let cur: { label: string; limit: number | null; valueLines: string[] } | null = null;
  for (const raw of lines) {
    const m = raw.match(BIO_HEADER_RE);
    if (m) {
      if (cur) {
        out.push({
          label: cur.label,
          limit: cur.limit,
          value: cur.valueLines.join("\n").replace(/^\n+|\s+$/g, ""),
        });
      }
      const rest = raw.slice(m[0].length);
      cur = {
        label: m[1].toUpperCase().replace(/\s+/g, " "),
        limit: m[2] ? parseInt(m[2], 10) : null,
        valueLines: rest ? [rest] : [],
      };
    } else if (cur) {
      cur.valueLines.push(raw);
    }
  }
  if (cur) {
    out.push({
      label: cur.label,
      limit: cur.limit,
      value: cur.valueLines.join("\n").replace(/^\n+|\s+$/g, ""),
    });
  }
  return out;
}

function serializeProfileBio(fields: BioField[]): string {
  return fields
    .map((f) => `${f.label}${f.limit ? ` (${f.limit} chars max)` : ""}: ${f.value}`)
    .join("\n\n");
}

function AutoResizeTextarea({
  value,
  onChange,
  className,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  ariaLabel?: string;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.max(80, el.scrollHeight) + "px";
  }, [value]);
  return (
    <textarea
      ref={ref}
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={1}
      className={cn(
        "w-full resize-none text-sm leading-relaxed rounded-md border border-input bg-background px-3 py-2 ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 whitespace-pre-wrap",
        className,
      )}
      style={{ minHeight: 80, overflow: "hidden" }}
    />
  );
}

function ProfileBioEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const fields = useMemo(() => parseProfileBio(value), [value]);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  if (!fields.length) {
    return (
      <AutoResizeTextarea value={value} onChange={onChange} ariaLabel="Generated bio" />
    );
  }

  function updateField(idx: number, newVal: string) {
    const next = fields.map((f, i) => (i === idx ? { ...f, value: newVal } : f));
    onChange(serializeProfileBio(next));
  }

  async function copyField(idx: number, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx((c) => (c === idx ? null : c)), 1500);
    } catch {
      toast.error("Couldn't copy");
    }
  }

  return (
    <div className="space-y-5">
      {fields.map((f, idx) => {
        const len = f.value.length;
        const over = f.limit != null && len > f.limit;
        return (
          <div key={idx} className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-foreground">
                {f.label}
              </label>
              <button
                type="button"
                onClick={() => copyField(idx, f.value)}
                className="text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                aria-label={`Copy ${f.label}`}
              >
                {copiedIdx === idx ? (
                  <>
                    <Check className="h-3 w-3" /> Copied
                  </>
                ) : (
                  <>
                    <CopyIcon className="h-3 w-3" /> Copy
                  </>
                )}
              </button>
            </div>
            <AutoResizeTextarea
              value={f.value}
              onChange={(v) => updateField(idx, v)}
              ariaLabel={f.label}
            />
            {f.limit != null && (
              <div
                className={`text-[11px] tabular-nums font-medium ${
                  over ? "text-accent" : "text-emerald-600"
                }`}
              >
                {len} / {f.limit} characters{over ? " — over limit" : ""}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function EditPanel({
  item,
  onSave,
  onCancel,
}: {
  item: ContentItem;
  onSave: (patch: Partial<ContentItem>) => void;
  onCancel: () => void;
}) {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const [body, setBody] = useState(item.body ?? "");
  const [imageUrl, setImageUrl] = useState<string | null>(item.image_url ?? null);
  const [linkUrl, setLinkUrl] = useState<string>(item.link_url ?? "");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  async function handleUpload(file: File | undefined) {
    if (!file || !user) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Image too large", { description: "Max 10MB" });
      return;
    }
    if (!/^image\//.test(file.type)) {
      toast.error("Please choose an image file");
      return;
    }
    setUploading(true);
    try {
      const ext = file.name.includes(".") ? file.name.split(".").pop() : "bin";
      const path = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("social-assets")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from("social-assets").getPublicUrl(path);
      await supabase.from("assets").insert({
        user_id: user.id,
        ...(brandId ? { brand_id: brandId } : {}),
        url: pub.publicUrl,
        filename: file.name,
        file_type: file.type,
        file_size_kb: Math.round(file.size / 1024),
        uploaded_at: new Date().toISOString(),
      });
      setImageUrl(pub.publicUrl);
    } catch (err: any) {
      toast.error("Upload failed", { description: (err as Error)?.message });
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-3">
      <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} />

      <div className="space-y-1.5">
        <div className="text-xs font-medium text-foreground">Add image</div>
        {imageUrl ? (
          <div className="relative inline-block">
            <img src={imageUrl} alt="" className="h-16 w-16 rounded-md border border-border object-cover" />
            <button
              type="button"
              onClick={() => setImageUrl(null)}
              className="absolute -right-1.5 -top-1.5 rounded-full bg-foreground text-background p-0.5 hover:bg-foreground/80"
              aria-label="Remove image"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleUpload(e.target.files?.[0])}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-2 h-3.5 w-3.5" />}
              Upload
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setLibraryOpen(true)}>
              From library
            </Button>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-foreground block">Add a link</label>
        <Input
          type="url"
          value={linkUrl}
          onChange={(e) => setLinkUrl(e.target.value)}
          placeholder="Paste a URL to include in your post."
          className="h-9 text-sm"
        />
      </div>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          onClick={() =>
            onSave({
              body,
              image_url: imageUrl,
              link_url: linkUrl.trim() ? linkUrl.trim() : null,
            } as Partial<ContentItem>)
          }
        >
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>

      <LibraryAssetsDrawer
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        userId={user?.id ?? null}
        brandId={brandId}
        onSelect={(url) => setImageUrl(url)}
      />
    </div>
  );
}

function DraftEditor({
  item,
  onPatch,
}: {
  item: ContentItem;
  onPatch: (id: string, patch: Partial<ContentItem>) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Pencil className="mr-2 h-3.5 w-3.5" /> Edit
      </Button>
    );
  }
  return (
    <EditPanel
      item={item}
      onSave={(patch) => {
        onPatch(item.id, patch);
        setOpen(false);
      }}
      onCancel={() => setOpen(false)}
    />
  );
}

function DraftActions({
  item,
  onPatch,
  onPublish,
  onDelete,
}: {
  item: ContentItem;
  onPatch: (id: string, patch: Partial<ContentItem>) => void;
  onPublish: (item: ContentItem, setPublishing: (v: boolean) => void) => void;
  onDelete: () => void;
}) {
  const navigate = useNavigate();
  const [scheduling, setScheduling] = useState(false);
  const [when, setWhen] = useState<string>("");
  const [publishing, setPublishing] = useState(false);
  const [copiedPosted, setCopiedPosted] = useState(false);

  async function handleCopyAndMarkPosted() {
    const text = htmlToPlain(item.body ?? "").trim();
    if (text) {
      await navigator.clipboard.writeText(text).catch(() => null);
    }
    const now = new Date().toISOString();
    await onPatch(item.id, { status: "published", published_at: now });
    setCopiedPosted(true);
    setTimeout(() => setCopiedPosted(false), 2000);
    toast.success(text ? "Copied and marked as posted." : "Marked as posted.");
  }

  if (item.status === "published") {
    return (
      <div className="space-y-2 mt-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1.5">
            <Check className="h-3.5 w-3.5" /> Published{item.published_at ? ` · ${new Date(item.published_at).toLocaleDateString()}` : ""}
          </span>
          <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={onDelete} title="Remove from MOXIEMO only — does not delete from LinkedIn">
            <Trash2 className="mr-2 h-3.5 w-3.5" /> Remove from here
          </Button>
        </div>
      </div>
    );
  }

  if (item.status === "queued" || item.status === "scheduled" || item.status === "publishing") {
    const label = item.status === "publishing" ? "Sending…"
      : item.status === "scheduled" ? `Scheduled · ${item.scheduled_for ? new Date(item.scheduled_for).toLocaleDateString() : ""}`
      : "In Social Queue";
    const color = item.status === "publishing" ? "text-blue-700 bg-blue-50 border-blue-200"
      : item.status === "scheduled" ? "text-violet-700 bg-violet-50 border-violet-200"
      : "text-amber-700 bg-amber-50 border-amber-200";
    return (
      <div className="space-y-2 mt-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`inline-flex items-center gap-1.5 text-xs font-medium border rounded-md px-2.5 py-1.5 ${color}`}>
            {label}
          </span>
          <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={onDelete}>
            <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2 mt-3">
      <div className="flex items-center gap-2 flex-wrap">
        <Button size="sm" variant="outline" onClick={() => onPublish(item, setPublishing)} disabled={publishing}>
          {publishing ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-2 h-3.5 w-3.5" />}
          {publishing ? "Publishing..." : "Publish now"}
        </Button>
        <Button size="sm" variant="outline" onClick={handleCopyAndMarkPosted} disabled={publishing || copiedPosted}>
          {copiedPosted ? <><Check className="mr-2 h-3.5 w-3.5" /> Copied!</> : <><CopyIcon className="mr-2 h-3.5 w-3.5" /> Copy &amp; mark as posted</>}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setScheduling((v) => !v)}>
          <CalendarClock className="mr-2 h-3.5 w-3.5" /> Schedule
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => onPatch(item.id, { status: "queued" })}
        >
          <ArrowRight className="mr-2 h-3.5 w-3.5" /> Add to Social Queue
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-destructive hover:text-destructive"
          onClick={onDelete}
        >
          <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
        </Button>
      </div>
      {scheduling && (
        <div className="flex items-center gap-2 flex-wrap rounded-md border border-border bg-muted/40 p-3">
          <Input
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className="h-9 w-56"
          />
          <Button
            size="sm"
            disabled={!when}
            onClick={() => {
              if (!when) return;
              const iso = new Date(when).toISOString();
              onPatch(item.id, { scheduled_for: iso, status: "scheduled" });
              setScheduling(false);
              setWhen("");
              toast.success("Scheduled in Social queue", {
                action: { label: "Go to Social", onClick: () => navigate("/app/social") },
              });
            }}
          >
            Confirm
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setScheduling(false);
              setWhen("");
            }}
          >
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

const REPURPOSE_PIECES = [
  "LinkedIn Post (from a key insight)",
  "LinkedIn Post (from a quotable moment)",
  "Instagram Caption",
  "Short-Form Video Script (from a key story)",
  "Email Section",
  "Newsletter Introduction",
  "Show Notes",
] as const;

const DEFAULT_REPURPOSE_SELECTION = new Set<string>([
  "LinkedIn Post (from a key insight)",
  "Email Section",
]);

const REPURPOSE_TO_PLATFORM: Record<string, string> = {
  "LinkedIn Post (from a key insight)": "LinkedIn Post",
  "LinkedIn Post (from a quotable moment)": "LinkedIn Post",
  "Instagram Caption": "Instagram Caption",
  "Short-Form Video Script (from a key story)": "Short-Form Video Script",
  "Email Section": "Newsletter Section",
  "Newsletter Introduction": "Newsletter Section",
  "Show Notes": "Podcast Script",
};

const REPURPOSE_MAX_BYTES = 10 * 1024 * 1024;

async function extractTranscriptText(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".txt") || file.type === "text/plain") {
    return await file.text();
  }
  if (name.endsWith(".docx") || file.type.includes("word")) {
    const mammoth = await import("mammoth/mammoth.browser");
    const buf = await file.arrayBuffer();
    const res = await (mammoth as any).extractRawText({ arrayBuffer: buf });
    return res.value || "";
  }
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    const pdfjs: any = await import("pdfjs-dist");
    try {
      const workerUrl = (await import("pdfjs-dist/build/pdf.worker.mjs?url")).default;
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    } catch {
      /* ignore */
    }
    const buf = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: buf }).promise;
    let out = "";
    const limit = Math.min(doc.numPages, 80);
    for (let i = 1; i <= limit; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      out += content.items.map((it: any) => it.str).join(" ") + "\n\n";
      if (out.length > 120000) break;
    }
    return out;
  }
  throw new Error("Unsupported file type. Please upload a PDF, DOCX, or TXT file.");
}

function RepurposeTab({
  userId,
  strategy,
  onSavedToDrafts,
}: {
  userId: string | null;
  strategy: any;
  onSavedToDrafts: (item: ContentItem) => void;
}) {
  const { checkGenerationLimit, handleGenerationResponse } = usePlan();
  const { brandId } = useBrand();
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [transcript, setTranscript] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set(DEFAULT_REPURPOSE_SELECTION));
  const [generating, setGenerating] = useState(false);
  const [stage, setStage] = useState<string>("");
  const [results, setResults] = useState<{ type: string; body: string }[]>([]);
  const [copyIdx, setCopyIdx] = useState<number | null>(null);
  const [savedIdx, setSavedIdx] = useState<number | null>(null);
  const [savingIdx, setSavingIdx] = useState<number | null>(null);
  const [sendingIdx, setSendingIdx] = useState<number | null>(null);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [activePillar, setActivePillar] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const allSelected = selected.size === REPURPOSE_PIECES.length;

  const repurposePillars: string[] = useMemo(() => {
    const raw = strategy?.content_pillars;
    if (!raw || !Array.isArray(raw)) return [];
    return raw
      .map((p: any) => (typeof p === "string" ? p : p?.name ?? p?.title ?? ""))
      .filter(Boolean)
      .slice(0, 5);
  }, [strategy]);

  function toggleSelect(label: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }

  function toggleAll() {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(REPURPOSE_PIECES));
  }

  async function pickFile(f: File | null) {
    if (!f) return;
    if (f.size > REPURPOSE_MAX_BYTES) {
      toast.error("File too large — max 10MB.");
      return;
    }
    setFile(f);
    setExtracting(true);
    try {
      const text = await extractTranscriptText(f);
      if (!text || text.trim().length < 100) {
        throw new Error("Couldn't read enough text from that file.");
      }
      setTranscript(text);
    } catch (e: any) {
      toast.error((e as Error)?.message || "Couldn't read that file.");
      setFile(null);
      setTranscript("");
    } finally {
      setExtracting(false);
    }
  }

  async function handleGenerate() {
    if (!transcript.trim()) {
      toast.error("Upload a transcript first.");
      return;
    }
    if (selected.size === 0) {
      toast.error("Select at least one piece to generate.");
      return;
    }
    const missingStrategy =
      !strategy?.positioning_statement ||
      !(Array.isArray(strategy?.voice_attributes) ? strategy.voice_attributes.length : strategy?.voice_attributes);
    if (missingStrategy) {
      toast.error("Complete your Brand Strategy first", {
        description: "MOXIE needs your positioning and voice to repurpose content that sounds like you.",
      });
      return;
    }
    if (!(await checkGenerationLimit())) return;
    setGenerating(true);
    setResults([]);
    setStage("Reading your transcript and finding the best moments...");
    try {
      // brief delay so users see the first stage message
      setTimeout(() => setStage(`Generating ${selected.size} piece${selected.size === 1 ? "" : "s"} of content...`), 1200);
      const { data, error } = await supabase.functions.invoke("repurpose-content", {
        body: {
          transcript,
          sourceName: file?.name ?? "transcript",
          pieces: Array.from(selected),
          strategy,
          pillar: activePillar,
        },
      });
      if (handleGenerationResponse(data, error)) return;
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      const pieces = ((data as any).pieces ?? []) as { type: string; body: string }[];
      if (!pieces.length) throw new Error("No content returned.");
      // Defensively strip any "Source: ..." attribution line the model may still emit.
      const cleaned = pieces.map((p) => ({
        ...p,
        body: (p.body ?? "")
          .replace(/(\r?\n)+\s*Source:\s*.+?\s*$/gim, "")
          .replace(/^\s*Source:\s*.+?\s*$/gim, "")
          .trim(),
      }));
      setResults(cleaned);
    } catch (e: any) {
      toast.error(aiErrorMessage("content", e));
    } finally {
      setGenerating(false);
      setStage("");
    }
  }

  async function handleCopy(idx: number, body: string) {
    try {
      await navigator.clipboard.writeText(body);
      setCopyIdx(idx);
      setTimeout(() => setCopyIdx((c) => (c === idx ? null : c)), 2000);
    } catch {
      toast.error("Couldn't copy");
    }
  }

  async function handleSaveToDrafts(idx: number, piece: { type: string; body: string }) {
    if (!userId || savingIdx === idx) return;
    setSavingIdx(idx);
    const platform = REPURPOSE_TO_PLATFORM[piece.type] ?? "LinkedIn Post";
    try {
      const { data, error } = await supabase
        .from("content_items")
        .insert({
          user_id: userId,
          ...(brandId ? { brand_id: brandId } : {}),
          platform,
          content_type: piece.type,
          topic: `Repurposed from ${file?.name ?? "transcript"}`,
          body: piece.body,
          status: "draft",
          source_filename: file?.name ?? null,
        } as any)
        .select()
        .single();
      if (error) throw error;
      onSavedToDrafts(data as ContentItem);
      setSavedIdx(idx);
      setTimeout(() => setSavedIdx((c) => (c === idx ? null : c)), 2000);
    } catch (e: any) {
      toast.error("Couldn't save", { description: (e as Error)?.message });
    } finally {
      setSavingIdx(null);
    }
  }

  async function handleSendToSocial(idx: number, piece: { type: string; body: string }) {
    if (!userId || sendingIdx === idx) return;
    const rawType = piece.type.toLowerCase();
    const targetPlatform = rawType.includes("linkedin") ? "linkedin"
      : rawType.includes("instagram") ? "instagram"
      : rawType.includes("facebook") ? "facebook"
      : null;
    if (!targetPlatform) {
      toast.error("This content type can't be sent to Social directly — save to Drafts instead.");
      return;
    }
    setSendingIdx(idx);
    try {
      const { data: saved, error: ciErr } = await supabase.from("content_items").insert({
        user_id: userId,
        ...(brandId ? { brand_id: brandId } : {}),
        platform: REPURPOSE_TO_PLATFORM[piece.type] ?? "LinkedIn Post",
        content_type: piece.type,
        topic: `Repurposed from ${file?.name ?? "transcript"}`,
        body: piece.body,
        status: "queued",
        source_filename: file?.name ?? null,
      } as any).select().single();
      if (ciErr) throw ciErr;
      await supabase.from("social_posts").upsert(
        {
          user_id: userId,
          ...(brandId ? { brand_id: brandId } : {}),
          platforms: [targetPlatform],
          content_by_platform: { [targetPlatform]: piece.body.trim() },
          status: "pending_approval",
          topic: `Repurposed from ${file?.name ?? "transcript"}`,
          source: "content",
          source_content_item_id: (saved as any).id,
        },
        { onConflict: "source_content_item_id" }
      );
      onSavedToDrafts(saved as ContentItem);
      toast.success("Sent to Social queue", {
        action: { label: "Go to Social", onClick: () => navigate("/app/social") },
      });
    } catch (e: any) {
      toast.error("Couldn't send", { description: (e as Error)?.message });
    } finally {
      setSendingIdx(null);
    }
  }

  function handleEditBody(idx: number, body: string) {
    setResults((prev) => prev.map((p, i) => (i === idx ? { ...p, body } : p)));
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 style={{ fontSize: 18, fontWeight: 600, color: "#15171C", margin: 0 }}>
          Turn one piece of content into many.
        </h2>
        <p style={{ fontSize: 13, color: "#9A9896", marginTop: 6, maxWidth: 640 }}>
          Upload a podcast transcript, webinar recording, or long-form article. MOXIEMO extracts the best moments and turns them into content across every platform.
        </p>
      </div>

      {/* Step 1 — Upload */}
      <Card className="shadow-none space-y-3" style={{ border: "1px solid #ECEAE5", borderRadius: 14, padding: 24 }}>
        <div>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", color: "#E85A46" }} className="uppercase mb-1">STEP 1</div>
          <label style={{ fontSize: 15, fontWeight: 600, color: "#15171C" }} className="block">Upload your transcript</label>
        </div>
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            pickFile(e.dataTransfer.files?.[0] ?? null);
          }}
          onClick={() => !file && inputRef.current?.click()}
          role="button"
          tabIndex={0}
          className="cursor-pointer text-center transition-colors"
          style={{
            border: "1.5px dashed #ECEAE5",
            borderRadius: 14,
            padding: 32,
            background: dragOver ? "#FFF5F4" : "transparent",
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            className="hidden"
            onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
          />
          {file ? (
            <div className="flex items-center justify-center gap-2">
              {extracting ? (
                <Loader2 className="h-5 w-5 text-accent animate-spin" />
              ) : (
                <FileText className="h-5 w-5 text-accent" />
              )}
              <span className="text-sm font-medium text-foreground">{file.name}</span>
              {!extracting && transcript && (
                <span className="text-xs text-muted-foreground">
                  · {transcript.length.toLocaleString()} chars
                </span>
              )}
              {!extracting && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setFile(null); setTranscript(""); }}
                  className="ml-1 rounded-full p-1 hover:bg-black/5"
                  aria-label="Remove file"
                >
                  <X className="h-3.5 w-3.5 text-muted-foreground" />
                </button>
              )}
            </div>
          ) : (
            <>
              <Upload className="mx-auto h-7 w-7 text-accent" />
              <p className="mt-3 text-sm font-medium text-foreground">
                Drop your transcript here
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={(e) => { e.stopPropagation(); inputRef.current?.click(); }}
              >
                Browse files
              </Button>
              <p className="mt-3 text-xs text-muted-foreground">
                PDF, TXT, or DOCX — max 10MB
              </p>
            </>
          )}
        </div>
      </Card>

      {/* Pillar selector (optional) */}
      {repurposePillars.length > 0 && (
        <Card className="shadow-none space-y-3" style={{ border: "1px solid #ECEAE5", borderRadius: 14, padding: 24 }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", color: "#E85A46" }} className="uppercase">
            ANCHOR TO A CONTENT PILLAR (OPTIONAL)
          </div>
          <div className="flex flex-wrap gap-2">
            {repurposePillars.map((p) => {
              const active = activePillar === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setActivePillar(active ? null : p)}
                  className="font-medium rounded-full border transition-colors"
                  style={{
                    padding: "6px 14px",
                    fontSize: 12,
                    background: active ? "#E85A46" : "#FFFFFF",
                    color: active ? "#FFFFFF" : "#E85A46",
                    borderColor: "#E85A46",
                  }}
                >
                  {p}
                </button>
              );
            })}
          </div>
          <p style={{ fontSize: 11, color: "#9A9896" }}>
            When selected, MOXIEMO frames extracted insights through this pillar and your brand positioning.
          </p>
        </Card>
      )}

      {/* Step 2 — Select */}
      <Card className="shadow-none space-y-3" style={{ border: "1px solid #ECEAE5", borderRadius: 14, padding: 24 }}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", color: "#E85A46" }} className="uppercase mb-1">STEP 2</div>
            <label style={{ fontSize: 15, fontWeight: 600, color: "#15171C" }} className="block">Select the type of content you want to generate</label>
          </div>
          <button
            type="button"
            onClick={toggleAll}
            className="text-xs text-accent font-medium hover:underline shrink-0"
          >
            {allSelected ? "Clear all" : "Select all"}
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {REPURPOSE_PIECES.map((label) => {
            const checked = selected.has(label);
            return (
              <label
                key={label}
                className="flex items-center gap-2.5 cursor-pointer transition-colors"
                style={{
                  padding: "10px 12px",
                  borderRadius: 8,
                  border: `1px solid ${checked ? "#E85A46" : "#ECEAE5"}`,
                  background: checked ? "#FFF5F4" : "#FFFFFF",
                  color: "#15171C",
                  fontSize: 13,
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleSelect(label)}
                  className="h-4 w-4 accent-accent shrink-0"
                  style={{ accentColor: "#E85A46" }}
                />
                <span>{label}</span>
              </label>
            );
          })}
        </div>
      </Card>

      {/* Step 3 — Generate */}
      <div className="space-y-3">
        <Button
          onClick={handleGenerate}
          disabled={generating || extracting || !transcript || selected.size === 0}
          className="hover:opacity-90 w-full"
          style={{ background: "#E85A46", color: "#FFFFFF", height: 44, borderRadius: 8, fontSize: 14, fontWeight: 600 }}
        >
          {generating ? (
            <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Repurposing...</>
          ) : (
            <><Wand2 className="mr-2 h-4 w-4" /> Repurpose with MOXIEMO</>
          )}
        </Button>
        {generating && stage && (
          <div className="text-sm text-muted-foreground italic">{stage}</div>
        )}
      </div>

      {/* Results */}
      {results.length > 0 && (
        <div className="space-y-4 animate-in fade-in duration-300">
          <div className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Sparkles className="h-3 w-3 text-accent" />
            <span className="font-medium text-foreground">{results.length}</span> piece{results.length === 1 ? "" : "s"} generated from {file?.name ?? "your transcript"}
          </div>
          {results.map((piece, idx) => (
            <Card key={idx} className="border-border shadow-soft overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border bg-muted/30">
                <span className="text-[11px] font-medium px-2 py-1 rounded-full bg-background border border-border">
                  {piece.type}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {piece.body.length.toLocaleString()} chars
                </span>
              </div>
              <div className="p-4">
                {editingIdx === idx ? (
                  <Textarea
                    value={piece.body}
                    onChange={(e) => handleEditBody(idx, e.target.value)}
                    rows={10}
                    className="resize-y min-h-[200px] text-sm leading-relaxed"
                  />
                ) : (
                  <div className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                    {piece.body}
                  </div>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-2 px-4 py-3 border-t border-border">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => handleCopy(idx, piece.body)}
                >
                  {copyIdx === idx ? <><Check className="mr-2 h-4 w-4" /> Copied!</> : <><CopyIcon className="mr-2 h-4 w-4" /> Copy</>}
                </Button>
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => handleSaveToDrafts(idx, piece)}
                  disabled={savingIdx === idx || savedIdx === idx}
                >
                  {savingIdx === idx ? (
                    <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</>
                  ) : savedIdx === idx ? (
                    <><Check className="mr-2 h-4 w-4" /> Saved to Drafts</>
                  ) : (
                    "Save to Drafts"
                  )}
                </Button>
                {["linkedin", "instagram", "facebook"].some((p) => piece.type.toLowerCase().includes(p)) && (
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => handleSendToSocial(idx, piece)}
                    disabled={sendingIdx === idx}
                  >
                    {sendingIdx === idx ? (
                      <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sending...</>
                    ) : (
                      <><ArrowRight className="mr-2 h-4 w-4" /> Send to Social</>
                    )}
                  </Button>
                )}
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => setEditingIdx(editingIdx === idx ? null : idx)}
                >
                  <Pencil className="mr-2 h-4 w-4" /> {editingIdx === idx ? "Done" : "Edit"}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
