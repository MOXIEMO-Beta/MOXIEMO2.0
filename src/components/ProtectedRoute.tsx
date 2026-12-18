import { Navigate, useLocation } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { PageLoader } from "@/components/ui/PageLoader";

// --- Onboarding cache (localStorage, keyed by user ID) ---
export function markOnboardingDone(userId: string) {
  try { localStorage.setItem(`moxie_ob_${userId}`, "1"); } catch { /* ignore */ }
}
function isOnboardingDone(userId: string): boolean {
  try { return localStorage.getItem(`moxie_ob_${userId}`) === "1"; } catch { return false; }
}

export function ProtectedRoute({
  children,
  requireOnboarding = true,
}: {
  children: React.ReactNode;
  requireOnboarding?: boolean;
}) {
  const { user, loading } = useAuth();
  const location = useLocation();
  const checkedRef = useRef(false);

  // null = not checked yet, true = done, false = not done
  const [dbOnboardingDone, setDbOnboardingDone] = useState<boolean | null>(null);

  useEffect(() => {
    if (!requireOnboarding || !user || checkedRef.current) return;

    // If localStorage already confirms onboarding, no need to hit DB.
    if (isOnboardingDone(user.id)) {
      setDbOnboardingDone(true);
      return;
    }

    // No localStorage signal — must check DB before deciding to redirect.
    checkedRef.current = true;
    supabase
      .from("profiles")
      .select("onboarding_completed, created_at")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) { setDbOnboardingDone(false); return; }

        if (data.onboarding_completed) {
          markOnboardingDone(user.id);
          setDbOnboardingDone(true);
          return;
        }

        // Existing-user bypass: account pre-dates today and has a strategy OR
        // completed discovery. Also covers brand-scoped strategies.
        const created = data.created_at ? new Date(data.created_at) : null;
        const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
        if (created && created < startOfToday) {
          Promise.all([
            // Check strategy by user_id (direct) OR brand ownership
            supabase.from("strategies").select("id").eq("user_id", user.id).limit(1).maybeSingle(),
            supabase
              .from("brands").select("id").eq("owner_id", user.id).limit(1).maybeSingle()
              .then(({ data: brand }) =>
                brand?.id
                  ? supabase.from("strategies").select("id").eq("brand_id", brand.id).limit(1).maybeSingle()
                  : Promise.resolve({ data: null })
              ),
            // Also treat completed discovery as sufficient to bypass onboarding
            supabase.from("discovery_sessions").select("id").eq("user_id", user.id).eq("status", "completed").limit(1).maybeSingle(),
          ]).then(([directStrat, brandStrat, discoverySess]) => {
            const hasStrategy = !!(directStrat.data || (brandStrat as any)?.data);
            const hasDiscovery = !!(discoverySess.data);
            if (hasStrategy || hasDiscovery) {
              supabase.from("profiles").update({ onboarding_completed: true }).eq("id", user.id).then(() => {
                markOnboardingDone(user.id);
                setDbOnboardingDone(true);
              });
            } else {
              setDbOnboardingDone(false);
            }
          });
        } else {
          setDbOnboardingDone(false);
        }
      });
  }, [user, requireOnboarding]);

  // --- Render decision ---
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/auth" state={{ from: location }} replace />;

  if (requireOnboarding) {
    // localStorage hit — no flicker, no DB wait
    if (isOnboardingDone(user.id)) return <>{children}</>;
    // DB check still in flight — show loader instead of redirecting
    if (dbOnboardingDone === null) return <PageLoader />;
    // DB confirmed not done
    if (!dbOnboardingDone) return <Navigate to="/onboarding" replace />;
  }

  return <>{children}</>;
}
