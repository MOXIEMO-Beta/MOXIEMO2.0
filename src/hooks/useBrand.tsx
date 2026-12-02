import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

type BrandCtx = {
  brandId: string | null;
  accountId: string | null;
  loading: boolean;
};

const BrandContext = createContext<BrandCtx>({ brandId: null, accountId: null, loading: true });

function brandCacheKey(userId: string) { return `moxie_brand_${userId}`; }

function readBrandCache(userId: string): { brandId: string; accountId: string } | null {
  try {
    const raw = localStorage.getItem(brandCacheKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function writeBrandCache(userId: string, data: { brandId: string; accountId: string }) {
  try { localStorage.setItem(brandCacheKey(userId), JSON.stringify(data)); } catch { /* ignore */ }
}

export function BrandProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();

  const cached = user ? readBrandCache(user.id) : null;
  const [brandId, setBrandId] = useState<string | null>(cached?.brandId ?? null);
  const [accountId, setAccountId] = useState<string | null>(cached?.accountId ?? null);
  const [loading, setLoading] = useState(cached === null && user !== null);

  useEffect(() => {
    if (!user) {
      setBrandId(null);
      setAccountId(null);
      setLoading(false);
      return;
    }

    const c = readBrandCache(user.id);
    if (!c) setLoading(true);

    const resolve = async () => {
      try {
        // Single query via caller_brand view — fastest path.
        const { data, error } = await supabase
          .from("caller_brand" as any)
          .select("brand_id, account_id")
          .maybeSingle();

        if (!error && (data as any)?.brand_id) {
          const bid = (data as any).brand_id as string;
          const aid = (data as any).account_id as string ?? null;
          setBrandId(bid);
          setAccountId(aid);
          setLoading(false);
          if (aid) writeBrandCache(user.id, { brandId: bid, accountId: aid });
          return;
        }

        // Fallback: direct accounts → brands lookup.
        const { data: acctData, error: acctErr } = await supabase
          .from("accounts")
          .select("id")
          .eq("owner_id", user.id)
          .maybeSingle();

        if (!acctErr && acctData?.id) {
          const { data: brandData, error: brandErr } = await supabase
            .from("brands")
            .select("id")
            .eq("account_id", acctData.id)
            .eq("is_primary", true)
            .maybeSingle();

          if (!brandErr && brandData?.id) {
            setBrandId(brandData.id);
            setAccountId(acctData.id);
            setLoading(false);
            writeBrandCache(user.id, { brandId: brandData.id, accountId: acctData.id });
            return;
          }
        }

        // No brand found — self-heal via edge function.
        const { error: healErr } = await supabase.functions.invoke("ensure-brand", { body: {} });
        if (healErr) {
          // Self-heal failed — set null but don't crash.
          setBrandId(null);
          setAccountId(null);
          setLoading(false);
          return;
        }

        // Re-fetch after creation.
        const { data: retry } = await supabase
          .from("caller_brand" as any)
          .select("brand_id, account_id")
          .maybeSingle();

        const bid = (retry as any)?.brand_id ?? null;
        const aid = (retry as any)?.account_id ?? null;
        setBrandId(bid);
        setAccountId(aid);
        setLoading(false);
        if (bid && aid) writeBrandCache(user.id, { brandId: bid, accountId: aid });
      } catch {
        // Network failure — keep cached values if any, don't crash.
        setBrandId(c?.brandId ?? null);
        setAccountId(c?.accountId ?? null);
        setLoading(false);
      }
    };

    resolve();
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <BrandContext.Provider value={{ brandId, accountId, loading }}>
      {children}
    </BrandContext.Provider>
  );
}

export function useBrand() {
  return useContext(BrandContext);
}
