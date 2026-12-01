import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";
import { useBrand } from "./useBrand";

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

export function AppProgressProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { brandId } = useBrand();
  const [discoveryComplete, setDiscoveryComplete] = useState(false);
  const [strategyExists, setStrategyExists] = useState(false);
  const [loading, setLoading] = useState(true);

  const fetch = useCallback(async () => {
    if (!user) {
      setDiscoveryComplete(false);
      setStrategyExists(false);
      setLoading(false);
      return;
    }
    const sessQ = supabase.from("discovery_sessions").select("status");
    const stratQ = supabase.from("strategies").select("id");
    const [sessRes, stratRes] = await Promise.all([
      (brandId ? sessQ.eq("brand_id", brandId) : sessQ.eq("user_id", user.id))
        .eq("status", "completed")
        .limit(1)
        .maybeSingle(),
      (brandId ? stratQ.eq("brand_id", brandId) : stratQ.eq("user_id", user.id))
        .maybeSingle(),
    ]);
    setDiscoveryComplete(!!sessRes.data);
    setStrategyExists(!!stratRes.data);
    setLoading(false);
  }, [user, brandId]);

  useEffect(() => {
    setLoading(true);
    fetch();
  }, [fetch]);

  return (
    <Ctx.Provider value={{ discoveryComplete, strategyExists, loading, refresh: fetch }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAppProgress() {
  return useContext(Ctx);
}
