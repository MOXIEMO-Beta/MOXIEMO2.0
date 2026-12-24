import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { useBrand } from "./useBrand";

type AppProgress = {
  discoveryComplete: boolean;
  strategyExists: boolean;
  synthesizing: boolean;
  loading: boolean;
  verified: boolean;
  refresh: () => void;
};

const Ctx = createContext<AppProgress>({
  discoveryComplete: false,
  strategyExists: false,
  synthesizing: false,
  loading: true,
  verified: false,
  refresh: () => {},
});

// Cache is keyed per user+brand so switching brands doesn't serve stale state.
function cacheKey(userId: string, brandId: string | null) {
  return `moxie_progress_${userId}_${brandId ?? "none"}`;
}

function readCache(userId: string, brandId: string | null): { discoveryComplete: boolean; strategyExists: boolean } | null {
  try {
    const raw = localStorage.getItem(cacheKey(userId, brandId));
    if (!raw) return null;
    return JSON.parse(raw);
  } catch { return null; }
}

function writeCache(userId: string, brandId: string | null, data: { discoveryComplete: boolean; strategyExists: boolean }) {
  try { localStorage.setItem(cacheKey(userId, brandId), JSON.stringify(data)); } catch { /* ignore */ }
}

export function AppProgressProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { brandId, loading: brandLoading } = useBrand();

  const cached = user ? readCache(user.id, brandId) : null;

  const [discoveryComplete, setDiscoveryComplete] = useState(cached?.discoveryComplete ?? false);
  const [strategyExists, setStrategyExists] = useState(cached?.strategyExists ?? false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [loading, setLoading] = useState(cached === null);
  const [verified, setVerified] = useState(false);

  const fetch = useCallback(async () => {
    if (!user) {
      setDiscoveryComplete(false); setStrategyExists(false); setSynthesizing(false);
      setLoading(false); setVerified(true);
      return;
    }

    // Query by active brand_id when available, fall back to user_id for legacy rows.
    const orFilter = brandId
      ? `user_id.eq.${user.id},brand_id.eq.${brandId}`
      : `user_id.eq.${user.id}`;

    const [sessRes, stratRes, synthRes] = await Promise.all([
      supabase
        .from("discovery_sessions")
        .select("status")
        .or(orFilter)
        .eq("status", "completed")
        .limit(1)
        .maybeSingle(),
      supabase
        .from("strategies")
        .select("id")
        .or(orFilter)
        .maybeSingle(),
      supabase
        .from("discovery_sessions")
        .select("synthesis_status")
        .or(orFilter)
        .in("synthesis_status" as any, ["pending", "in_progress"])
        .limit(1)
        .maybeSingle(),
    ]);

    const dc = !!sessRes.data;
    const se = !!stratRes.data;
    const sy = !!synthRes.data;
    setDiscoveryComplete(dc);
    setStrategyExists(se);
    setSynthesizing(sy);
    setLoading(false);
    setVerified(true);
    writeCache(user.id, brandId, { discoveryComplete: dc, strategyExists: se });
  }, [user, brandId]);

  useEffect(() => {
    // Wait for brand to resolve before fetching — avoids a double-fetch on mount.
    if (brandLoading) return;
    if (!user) { setLoading(false); setVerified(true); return; }

    const c = readCache(user.id, brandId);
    if (c) {
      // Apply cache immediately so the gate doesn't flash, then verify in background.
      setDiscoveryComplete(c.discoveryComplete);
      setStrategyExists(c.strategyExists);
      setLoading(false);
    } else {
      setLoading(true);
      setVerified(false);
    }
    fetch();
  }, [fetch, user, brandId, brandLoading]); // re-runs when active brand changes

  return (
    <Ctx.Provider value={{ discoveryComplete, strategyExists, synthesizing, loading, verified, refresh: fetch }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAppProgress() {
  return useContext(Ctx);
}
