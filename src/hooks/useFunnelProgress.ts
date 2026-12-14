import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

export type FunnelStep = "onboarding" | "discovery" | "strategy" | "paid";

export type FunnelProgress = {
  step: FunnelStep;
  loading: boolean;
  advance: (to: FunnelStep) => Promise<void>;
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

function funnelCacheKey(userId: string) { return `moxie_funnel_${userId}`; }

function readFunnelCache(userId: string): FunnelStep | null {
  try {
    const raw = localStorage.getItem(funnelCacheKey(userId));
    return (raw as FunnelStep) ?? null;
  } catch { return null; }
}

function writeFunnelCache(userId: string, step: FunnelStep) {
  try { localStorage.setItem(funnelCacheKey(userId), step); } catch { /* ignore */ }
}

// Single parallel query — no sequential round-trips.
async function deriveFunnelStep(userId: string): Promise<FunnelStep> {
  // Look up primary brand so we can OR-filter by both user_id and brand_id.
  const { data: brandRow } = await supabase
    .from("brands")
    .select("id")
    .eq("owner_id", userId)
    .eq("is_primary", true)
    .maybeSingle();
  const brandId = (brandRow as { id?: string } | null)?.id ?? null;
  const orFilter = brandId
    ? `user_id.eq.${userId},brand_id.eq.${brandId}`
    : `user_id.eq.${userId}`;

  const [profileRes, discoveryRes, strategyRes, accountRes] = await Promise.all([
    supabase.from("profiles").select("onboarding_completed").eq("id", userId).maybeSingle(),
    supabase.from("discovery_sessions").select("id").or(orFilter).eq("status", "completed").limit(1).maybeSingle(),
    supabase.from("strategies").select("id").or(orFilter).maybeSingle(),
    supabase.from("accounts").select("plan, subscription_status").eq("owner_id", userId).maybeSingle(),
  ]);

  const profile = profileRes.data as { onboarding_completed?: boolean } | null;
  const acct = accountRes.data as { plan?: string; subscription_status?: string } | null;
  const isActivePaid =
    acct?.plan &&
    ["clarity", "momentum"].includes(acct.plan) &&
    ["active"].includes(acct.subscription_status ?? "");

  if (isActivePaid) return "paid";
  if (strategyRes.data) return "strategy";
  if (discoveryRes.data) return "discovery";
  if (profile?.onboarding_completed) return "discovery";
  return "onboarding";
}

export function useFunnelProgress(): FunnelProgress {
  const { user } = useAuth();

  const cached = user ? readFunnelCache(user.id) : null;
  const [step, setStep] = useState<FunnelStep>(cached ?? "onboarding");
  // No loading state if cache exists — renders immediately.
  const [loading, setLoading] = useState(cached === null && user !== null);

  useEffect(() => {
    if (!user) { setLoading(false); return; }

    const c = readFunnelCache(user.id);
    if (!c) setLoading(true);

    // Always re-derive silently in background — cache may be stale after payment/cancellation.
    deriveFunnelStep(user.id)
      .then((derived) => {
        setStep(derived);
        setLoading(false);
        writeFunnelCache(user.id, derived);
        // Write back to DB only if changed — avoids spurious writes.
        if (c !== derived) {
          supabase
            .from("profiles")
            .update({ funnel_step: derived, funnel_updated_at: new Date().toISOString() } as any)
            .eq("id", user.id)
            .then(() => { /* fire and forget */ });
        }
      })
      .catch(() => {
        // Network error — keep cached step, don't block user.
        setLoading(false);
      });
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const advance = useCallback(async (to: FunnelStep) => {
    if (!user) return;
    setStep(to);
    writeFunnelCache(user.id, to);
    // Write to DB in background — UI already moved.
    supabase
      .from("profiles")
      .update({ funnel_step: to, funnel_updated_at: new Date().toISOString() } as any)
      .eq("id", user.id)
      .then(() => { /* fire and forget */ });
  }, [user]);

  return { step, loading, advance, redirectPath: stepToPath(step) };
}
