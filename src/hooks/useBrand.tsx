import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

export type Brand = { id: string; name: string; is_primary: boolean };

type BrandCtx = {
  brandId: string | null;
  accountId: string | null;
  allBrands: Brand[];
  loading: boolean;
  switchBrand: (id: string) => void;
  refreshBrands: () => Promise<void>;
};

const BrandContext = createContext<BrandCtx>({
  brandId: null, accountId: null, allBrands: [], loading: true,
  switchBrand: () => {}, refreshBrands: async () => {},
});

function activeBrandKey(userId: string) { return `moxie_active_brand_${userId}`; }
function brandCacheKey(userId: string) { return `moxie_brand_${userId}`; }

function readActiveId(userId: string): string | null {
  try { return localStorage.getItem(activeBrandKey(userId)); } catch { return null; }
}
function writeActiveId(userId: string, id: string) {
  try { localStorage.setItem(activeBrandKey(userId), id); } catch { /* ignore */ }
}
function readBrandCache(userId: string): { brandId: string; accountId: string; brands?: Brand[] } | null {
  try { const r = localStorage.getItem(brandCacheKey(userId)); return r ? JSON.parse(r) : null; } catch { return null; }
}
function writeBrandCache(userId: string, data: { brandId: string; accountId: string; brands?: Brand[] }) {
  try { localStorage.setItem(brandCacheKey(userId), JSON.stringify(data)); } catch { /* ignore */ }
}

export function BrandProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();

  const cached = user ? readBrandCache(user.id) : null;
  const [brandId, setBrandId] = useState<string | null>(cached?.brandId ?? null);
  const [accountId, setAccountId] = useState<string | null>(cached?.accountId ?? null);
  const [allBrands, setAllBrands] = useState<Brand[]>(cached?.brands ?? []);
  const [loading, setLoading] = useState(cached === null && user !== null);

  const resolve = useCallback(async () => {
    if (!user) {
      setBrandId(null); setAccountId(null); setAllBrands([]); setLoading(false);
      return;
    }

    try {
      // 1. Get account
      const { data: acctData } = await supabase
        .from("accounts").select("id").eq("owner_id", user.id).maybeSingle();

      let aid: string | null = acctData?.id ?? null;

      if (!aid) {
        // Self-heal: ensure brand creates account + primary brand
        await supabase.functions.invoke("ensure-brand", { body: {} });
        const { data: retry } = await supabase
          .from("accounts").select("id").eq("owner_id", user.id).maybeSingle();
        aid = retry?.id ?? null;
      }

      if (!aid) { setLoading(false); return; }

      setAccountId(aid);

      // 2. Load ALL brands for this account
      const { data: brands } = await supabase
        .from("brands")
        .select("id, name, is_primary")
        .eq("account_id", aid)
        .order("is_primary", { ascending: false });

      const list: Brand[] = (brands ?? []) as Brand[];

      if (list.length === 0) {
        // Self-heal: no brands found
        await supabase.functions.invoke("ensure-brand", { body: {} });
        const { data: retryBrands } = await supabase
          .from("brands").select("id, name, is_primary")
          .eq("account_id", aid).order("is_primary", { ascending: false });
        const retryList: Brand[] = (retryBrands ?? []) as Brand[];
        setAllBrands(retryList);
        const primary = retryList.find((b) => b.is_primary) ?? retryList[0] ?? null;
        if (primary) {
          setBrandId(primary.id);
          writeBrandCache(user.id, { brandId: primary.id, accountId: aid, brands: retryList });
          writeActiveId(user.id, primary.id);
        }
        setLoading(false);
        return;
      }

      setAllBrands(list);

      // 3. Restore last active brand (or fall back to primary)
      const savedId = readActiveId(user.id);
      const saved = savedId ? list.find((b) => b.id === savedId) : null;
      const active = saved ?? list.find((b) => b.is_primary) ?? list[0];

      setBrandId(active.id);
      writeBrandCache(user.id, { brandId: active.id, accountId: aid, brands: list });
      writeActiveId(user.id, active.id);
      setLoading(false);
    } catch {
      const c = readBrandCache(user.id);
      setBrandId(c?.brandId ?? null);
      setAccountId(c?.accountId ?? null);
      setLoading(false);
    }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { resolve(); }, [resolve]);

  const switchBrand = useCallback((id: string) => {
    if (!user) return;
    setBrandId(id);
    writeActiveId(user.id, id);
    // Read existing cache so we never overwrite a freshly-written brand list
    // with a stale snapshot captured in this closure.
    const existing = readBrandCache(user.id);
    const brands = existing?.brands ?? allBrands;
    if (accountId) writeBrandCache(user.id, { brandId: id, accountId, brands });
  }, [user, accountId, allBrands]);

  return (
    <BrandContext.Provider value={{ brandId, accountId, allBrands, loading, switchBrand, refreshBrands: resolve }}>
      {children}
    </BrandContext.Provider>
  );
}

export function useBrand() {
  return useContext(BrandContext);
}
