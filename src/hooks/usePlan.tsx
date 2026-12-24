import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { currentMonthKey, GENERATION_LIMIT, PlanId } from "@/lib/planConfig";
import { toast } from "sonner";

type Usage = { generations_used: number; month: string; reset_date?: string | null } | null;

type ServerUsage = { plan?: string; used?: number; limit?: number | null; month?: string; reset_date?: string | null };

type Ctx = {
  plan: PlanId;
  subscriptionStatus: string;
  usage: Usage;
  loading: boolean;
  verified: boolean;
  refresh: () => Promise<void>;
  /** Check before firing a generation. Returns true if allowed. If false, opens upgrade dialog. */
  checkGenerationLimit: () => Promise<boolean>;
  /** Refresh usage after a server-side generation (server already incremented). */
  incrementUsage: () => Promise<void>;
  /** Inspect the response from a generation edge function. Returns true if the server blocked the call. */
  handleGenerationResponse: (data: unknown, error: unknown) => boolean;
  /** Apply a usage snapshot returned by the server (avoids a refetch). */
  applyServerUsage: (u: ServerUsage | undefined | null) => void;
  openUpgrade: (forPlan?: PlanId) => void;
  upgradeOpen: PlanId | null;
  closeUpgrade: () => void;
};

const PlanContext = createContext<Ctx | null>(null);

function planCacheKey(userId: string) { return `moxie_plan_${userId}`; }
function readPlanCache(userId: string): { plan: PlanId; subscriptionStatus: string } | null {
  try {
    const raw = localStorage.getItem(planCacheKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function writePlanCache(userId: string, data: { plan: PlanId; subscriptionStatus: string }) {
  try { localStorage.setItem(planCacheKey(userId), JSON.stringify(data)); } catch { /* ignore */ }
}

export function PlanProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();

  const planCache = user ? readPlanCache(user.id) : null;

  // If user just returned from Stripe checkout, force a fresh fetch even if cache exists.
  // This prevents the brief "inactive" flash while the webhook catches up.
  const justPaid = (() => {
    try { return !!sessionStorage.getItem("moxie_just_paid"); } catch { return false; }
  })();

  const [plan, setPlan] = useState<PlanId>(planCache?.plan ?? "clarity");
  const [subscriptionStatus, setSubscriptionStatus] = useState<string>(planCache?.subscriptionStatus ?? "inactive");
  const [usage, setUsage] = useState<Usage>(null);
  // If cache hit AND user didn't just pay, don't block rendering.
  const [loading, setLoading] = useState(planCache === null || justPaid);
  const [verified, setVerified] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState<PlanId | null>(null);

  const fetchAll = useCallback(async () => {
    if (!user) {
      setPlan("clarity");
      setUsage(null);
      setLoading(false);
      return;
    }
    const [acctRes, usageRes] = await Promise.all([
      supabase.from("accounts").select("plan, subscription_status").eq("owner_id", user.id).maybeSingle(),
      supabase
        .from("usage_tracking")
        .select("generations_used, month, last_reset, reset_date")
        .eq("user_id", user.id)
        .order("last_reset", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    const acct = acctRes.error ? null : acctRes.data;
    const usageRow = usageRes.error ? null : usageRes.data;
    type UsageRow = { reset_date?: string | null };
    const usage = usageRow as (typeof usageRow & UsageRow) | null;
    const p = ((acct as { plan?: string } | null)?.plan as PlanId) || "clarity";
    const status = (acct as { subscription_status?: string } | null)?.subscription_status ?? "inactive";
    setPlan(p);
    setSubscriptionStatus(status);
    writePlanCache(user.id, { plan: p, subscriptionStatus: status });
    setVerified(true);
    // Clear the just-paid flag now that the fresh fetch has landed.
    try { sessionStorage.removeItem("moxie_just_paid"); } catch { /* ignore */ }
    if (usage) {
      // If the stored period has already elapsed, the next server-side
      // generation will reset to 0. Reflect that optimistically in the UI.
      const resetAt = usage.reset_date ? new Date(usage.reset_date) : null;
      const elapsed = resetAt && !isNaN(resetAt.getTime()) && resetAt.getTime() <= Date.now();
      setUsage({
        generations_used: elapsed ? 0 : (usage.generations_used ?? 0),
        month: usage.month,
        reset_date: usage.reset_date ?? null,
      });
    } else {
      setUsage({ generations_used: 0, month: currentMonthKey(), reset_date: null });
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const openUpgrade = useCallback((forPlan?: PlanId) => {
    setUpgradeOpen(forPlan ?? plan);
  }, [plan]);

  const closeUpgrade = useCallback(() => setUpgradeOpen(null), []);

  const checkGenerationLimit = useCallback(async (): Promise<boolean> => {
    if (!user) return false;
    const limit = GENERATION_LIMIT[plan];
    const used = usage?.generations_used ?? 0;
    if (used >= limit) {
      if (plan === "clarity") {
        setUpgradeOpen("clarity");
      } else {
        toast.error("You've used all your generations this month. Your limit resets at the start of your next billing period.");
      }
      return false;
    }
    return true;
  }, [user, plan, usage]);

  const incrementUsage = useCallback(async () => {
    // Server-side enforcement increments and returns the new usage via the
    // generation response. We just refresh from the DB to stay in sync.
    await fetchAll();
  }, [fetchAll]);

  const applyServerUsage = useCallback((u: ServerUsage | undefined | null) => {
    if (!u || typeof u.used !== "number") return;
    const month = u.month || currentMonthKey();
    setUsage({ generations_used: u.used, month, reset_date: u.reset_date ?? null });
    if (u.plan && u.plan !== plan) setPlan(u.plan as PlanId);
  }, [plan]);

  const handleGenerationResponse = useCallback((data: unknown, error: unknown): boolean => {
    const d = (data ?? {}) as { limit_reached?: boolean; usage?: ServerUsage } & ServerUsage;
    if (d?.limit_reached) {
      applyServerUsage({ plan: d.plan, used: d.used, limit: d.limit, month: d.month, reset_date: d.reset_date });
      const hitPlan = (d.plan as PlanId) ?? plan;
      if (hitPlan === "clarity") {
        setUpgradeOpen("clarity");
      } else {
        toast.error("You've used all your generations this month. Your limit resets at the start of your next billing period.");
      }
      return true;
    }
    const errMsg = (error as { message?: string } | null)?.message ?? "";
    if (errMsg.toLowerCase().includes("limit_reached")) {
      if (plan === "clarity") {
        setUpgradeOpen(plan);
      } else {
        toast.error("You've used all your generations this month. Your limit resets at the start of your next billing period.");
      }
      return true;
    }
    if (d?.usage) applyServerUsage(d.usage);
    return false;
  }, [plan, applyServerUsage]);

  const value = useMemo<Ctx>(
    () => ({ plan, subscriptionStatus, usage, loading, verified, refresh: fetchAll, checkGenerationLimit, incrementUsage, handleGenerationResponse, applyServerUsage, openUpgrade, upgradeOpen, closeUpgrade }),
    [plan, subscriptionStatus, usage, loading, verified, fetchAll, checkGenerationLimit, incrementUsage, handleGenerationResponse, applyServerUsage, openUpgrade, upgradeOpen, closeUpgrade],
  );

  return <PlanContext.Provider value={value}>{children}</PlanContext.Provider>;
}

export function usePlan() {
  const ctx = useContext(PlanContext);
  if (!ctx) throw new Error("usePlan must be used within PlanProvider");
  return ctx;
}