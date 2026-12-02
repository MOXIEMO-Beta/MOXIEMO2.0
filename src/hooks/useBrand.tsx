import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

type BrandCtx = {
  brandId: string | null;
  accountId: string | null;
  loading: boolean;
};

const BrandContext = createContext<BrandCtx>({ brandId: null, accountId: null, loading: true });

export function BrandProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [brandId, setBrandId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) { setBrandId(null); setAccountId(null); setLoading(false); return; }
    setLoading(true);

    const resolve = async () => {
      // 1. Try caller_brand view first
      const { data, error } = await supabase
        .from("caller_brand" as any)
        .select("brand_id, account_id")
        .maybeSingle();

      if (!error && (data as any)?.brand_id) {
        setBrandId((data as any).brand_id);
        setAccountId((data as any).account_id ?? null);
        setLoading(false);
        return;
      }

      // 2. caller_brand returned nothing (view missing or no brand row) — look up directly
      const { data: acctData } = await supabase
        .from("accounts")
        .select("id")
        .eq("owner_id", user.id)
        .maybeSingle();

      if (acctData?.id) {
        const { data: brandData } = await supabase
          .from("brands")
          .select("id")
          .eq("account_id", acctData.id)
          .eq("is_primary", true)
          .maybeSingle();

        if (brandData?.id) {
          setBrandId(brandData.id);
          setAccountId(acctData.id);
          setLoading(false);
          return;
        }
      }

      // 3. No brand found — trigger self-heal via edge function (creates account+brand)
      try {
        await supabase.functions.invoke("ensure-brand", { body: {} });
        // Re-fetch after creation
        const { data: retry } = await supabase
          .from("caller_brand" as any)
          .select("brand_id, account_id")
          .maybeSingle();
        setBrandId((retry as any)?.brand_id ?? null);
        setAccountId((retry as any)?.account_id ?? null);
      } catch {
        setBrandId(null);
        setAccountId(null);
      }
      setLoading(false);
    };

    resolve();
  }, [user]);

  return <BrandContext.Provider value={{ brandId, accountId, loading }}>{children}</BrandContext.Provider>;
}

export function useBrand() {
  return useContext(BrandContext);
}
