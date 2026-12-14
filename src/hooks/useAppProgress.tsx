import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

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

function cacheKey(userId: string) { return `moxie_progress_${userId}`; }

function readCache(userId: string): { discoveryComplete: boolean; strategyExists: boolean } | null {
  try {
    const raw = localStorage.getItem(cacheKey(userId));
    if (!raw) return null;
    return JSON.parse(raw);
  } catch { return null; }
}

function writeCache(userId: string, data: { discoveryComplete: boolean; strategyExists: boolean }) {
  try { localStorage.setItem(cacheKey(userId), JSON.stringify(data)); } catch { /* ignore */ }
}

export function AppProgressProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();

  const cached = user ? readCache(user.id) : null;

  const [discoveryComplete, setDiscoveryComplete] = useState(cached?.discoveryComplete ?? false);
  const [strategyExists, setStrategyExists] = useState(cached?.strategyExists ?? false);
  const [synthesizing, setSynthesizing] = useState(false);
  // If we have a cache hit, don't block — load: false immediately, refresh in background.
  const [loading, setLoading] = useState(cached === null);
  // verified = true only after the first real DB fetch completes (not just cache).
  const [verified, setVerified] = useState(false);

  const fetch = useCallback(async () => {
    if (!user) {
      setDiscoveryComplete(false);
      setStrategyExists(false);
      setSynthesizing(false);
      setLoading(false);
      return;
    }

    // Look up primary brand_id so we can query by either user_id OR brand_id.
    const { data: brandRow } = await supabase
      .from("brands")
      .select("id")
      .eq("owner_id", user.id)
      .eq("is_primary", true)
      .maybeSingle();
    const brandId = (brandRow as { id?: string } | null)?.id ?? null;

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
    writeCache(user.id, { discoveryComplete: dc, strategyExists: se });
  }, [user]);

  useEffect(() => {
    // If no cache for this user, show loading. Otherwise refresh silently in background.
    if (!user) { setLoading(false); return; }
    const c = readCache(user.id);
    if (!c) setLoading(true);
    fetch();
  }, [fetch, user]);

  return (
    <Ctx.Provider value={{ discoveryComplete, strategyExists, synthesizing, loading, verified, refresh: fetch }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAppProgress() {
  return useContext(Ctx);
}
