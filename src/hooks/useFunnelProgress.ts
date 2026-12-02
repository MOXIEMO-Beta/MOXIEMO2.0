import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

export type FunnelStep = "onboarding" | "discovery" | "strategy" | "paid";

export type FunnelProgress = {
  step: FunnelStep;
  loading: boolean;
  // Call this whenever a step transition happens — writes to DB immediately.
  advance: (to: FunnelStep) => Promise<void>;
  // The route to redirect the user to based on current step.
  redirectPath: string;
};

function stepToPath(step: FunnelStep): string {
  switch (step) {
    case "onboarding": return "/onboarding";
    case "discovery":  return "/discovery";
    case "strategy":   return "/strategy/preview";
    case "paid":       return "/app";
  }
}

// Derives funnel step from live DB state — used for backfill on users who
// existed before funnel_step column was added, and as a fallback.
async function deriveFunnelStep(userId: string): Promise<FunnelStep> {
  const [profileRes, discoveryRes, strategyRes, accountRes] = await Promise.all([
    supabase.from("profiles").select("onboarding_completed, funnel_step").eq("id", userId).maybeSingle(),
    supabase.from("discovery_sessions").select("status").eq("user_id", userId).eq("status", "completed").limit(1).maybeSingle(),
    supabase.from("strategies").select("id").eq("user_id", userId).maybeSingle(),
    supabase.from("accounts").select("plan, subscription_status").eq("owner_id", userId).maybeSingle(),
  ]);

  const profile = profileRes.data as { onboarding_completed?: boolean; funnel_step?: string } | null;
  const acct = accountRes.data as { plan?: string; subscription_status?: string } | null;
  // Only treat as paid if subscription is genuinely active — not canceled/past_due.
  const isActivePaid =
    acct?.plan && acct.plan !== "founding_member" &&
    ["active", "trialing"].includes(acct.subscription_status ?? "");

  if (isActivePaid) return "paid";
  if (strategyRes.data) return "strategy";
  if (discoveryRes.data) return "strategy"; // discovery done but no strategy yet = at strategy/generating
  if (profile?.onboarding_completed) return "discovery";
  return "onboarding";
}

export function useFunnelProgress(): FunnelProgress {
  const { user } = useAuth();
  const [step, setStep] = useState<FunnelStep>("onboarding");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) { setLoading(false); return; }

    (async () => {
      setLoading(true);
      try {
        // Try funnel_step column first (fast path — single row read).
        const { data, error } = await supabase
          .from("profiles")
          .select("funnel_step")
          .eq("id", user.id)
          .maybeSingle();

        const stored = (data as { funnel_step?: string } | null)?.funnel_step as FunnelStep | undefined;

        // Always re-derive — funnel_step in DB can be stale (e.g. "paid" but
        // subscription was later canceled). deriveFunnelStep is the source of truth.
        const derived = await deriveFunnelStep(user.id);
        setStep(derived);
        // Only write back if it changed to avoid unnecessary DB writes.
        if (!error && stored !== derived) {
          await supabase.from("profiles").update({ funnel_step: derived, funnel_updated_at: new Date().toISOString() } as any).eq("id", user.id);
        }
      } catch {
        // If all else fails, default to onboarding — safest fallback.
        setStep("onboarding");
      } finally {
        setLoading(false);
      }
    })();
  }, [user]);

  const advance = useCallback(async (to: FunnelStep) => {
    if (!user) return;
    setStep(to);
    await supabase
      .from("profiles")
      .update({ funnel_step: to, funnel_updated_at: new Date().toISOString() } as any)
      .eq("id", user.id);
  }, [user]);

  return {
    step,
    loading,
    advance,
    redirectPath: stepToPath(step),
  };
}
