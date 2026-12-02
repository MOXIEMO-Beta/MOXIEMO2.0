import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

type AppProgress = {
  discoveryComplete: boolean;
  strategyExists: boolean;
  loading: boolean;
  refresh: () => void;
};

const Ctx = createContext<AppProgress>({
  discoveryComplete: false,
  strategyExists: false,
  loading: true,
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
  // If we have a cache hit, don't block — load: false immediately, refresh in background.
  const [loading, setLoading] = useState(cached === null);

  const fetch = useCallback(async () => {
    if (!user) {
      setDiscoveryComplete(false);
      setStrategyExists(false);
      setLoading(false);
      return;
    }
    const [sessRes, stratRes] = await Promise.all([
      supabase.from("discovery_sessions").select("status")
        .eq("user_id", user.id)
        .eq("status", "completed")
        .limit(1)
        .maybeSingle(),
      supabase.from("strategies").select("id")
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);
    const dc = !!sessRes.data;
    const se = !!stratRes.data;
    setDiscoveryComplete(dc);
    setStrategyExists(se);
    setLoading(false);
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
    <Ctx.Provider value={{ discoveryComplete, strategyExists, loading, refresh: fetch }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAppProgress() {
  return useContext(Ctx);
}
