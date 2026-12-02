import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";

type Ctx = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isAdmin: boolean;
  adminLoading: boolean;
};

const AuthContext = createContext<Ctx>({
  user: null,
  session: null,
  loading: true,
  isAdmin: false,
  adminLoading: true,
});

const ADMIN_CACHE_PREFIX = "moxie_admin_";

function readAdminCache(userId: string): boolean | null {
  try {
    const raw = localStorage.getItem(`${ADMIN_CACHE_PREFIX}${userId}`);
    return raw === null ? null : raw === "1";
  } catch { return null; }
}

function writeAdminCache(userId: string, isAdmin: boolean) {
  try { localStorage.setItem(`${ADMIN_CACHE_PREFIX}${userId}`, isAdmin ? "1" : "0"); } catch { /* ignore */ }
}

async function fetchIsAdmin(userId: string): Promise<boolean> {
  const { data } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", userId)
    .maybeSingle();
  const result = data?.is_admin === true;
  writeAdminCache(userId, result);
  return result;
}

// Reads stored Supabase session from localStorage synchronously — zero network round-trip.
function readStoredSession(): Session | null {
  try {
    const projectRef = import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "";
    const keys = projectRef
      ? [`sb-${projectRef}-auth-token`]
      : Object.keys(localStorage).filter((k) => k.startsWith("sb-") && k.endsWith("-auth-token"));
    for (const key of keys) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { access_token?: string; expires_at?: number; user?: User };
      if (parsed?.access_token && parsed?.user) {
        const expiresAt = parsed.expires_at ?? 0;
        if (expiresAt * 1000 > Date.now() + 5000) return parsed as unknown as Session;
      }
    }
  } catch { /* ignore */ }
  return null;
}

function clearMoxieCaches() {
  try {
    Object.keys(localStorage)
      .filter((k) =>
        k.startsWith("moxie_progress_") ||
        k.startsWith("moxie_plan_") ||
        k.startsWith("moxie_admin_") ||
        k.startsWith("moxie_ob_") ||
        k.startsWith("moxie_funnel_") ||
        k.startsWith("moxie_brand_")
      )
      .forEach((k) => localStorage.removeItem(k));
  } catch { /* ignore */ }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const storedSession = readStoredSession();
  const [session, setSession] = useState<Session | null>(storedSession);
  const [loading, setLoading] = useState(storedSession === null);

  // Initialise isAdmin from cache synchronously — no extra DB query on return visits.
  const cachedAdmin = storedSession?.user ? readAdminCache(storedSession.user.id) : null;
  const [isAdmin, setIsAdmin] = useState(cachedAdmin === true);
  // Only mark adminLoading if cache is empty — otherwise it's already known.
  const [adminLoading, setAdminLoading] = useState(cachedAdmin === null && storedSession !== null);

  const queryClient = useQueryClient();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
      if (data.session?.user) {
        const cached = readAdminCache(data.session.user.id);
        if (cached !== null) {
          setIsAdmin(cached);
          setAdminLoading(false);
          // Still refresh in background to catch permission changes.
          fetchIsAdmin(data.session.user.id).then((v) => setIsAdmin(v));
        } else {
          setAdminLoading(true);
          fetchIsAdmin(data.session.user.id).then((v) => {
            setIsAdmin(v);
            setAdminLoading(false);
          });
        }
      } else {
        setAdminLoading(false);
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((evt, s) => {
      setSession(s);
      setLoading(false);

      if (evt === "SIGNED_OUT") {
        queryClient.clear();
        setIsAdmin(false);
        setAdminLoading(false);
        clearMoxieCaches();
        return;
      }

      if (evt === "SIGNED_IN" || evt === "TOKEN_REFRESHED") {
        if (!s?.user) return;
        const cached = readAdminCache(s.user.id);
        if (cached !== null) {
          setIsAdmin(cached);
          setAdminLoading(false);
          // Refresh in background silently.
          fetchIsAdmin(s.user.id).then((v) => setIsAdmin(v));
        } else {
          setAdminLoading(true);
          fetchIsAdmin(s.user.id).then((v) => {
            setIsAdmin(v);
            setAdminLoading(false);
          });
        }
      }
    });

    return () => sub.subscription.unsubscribe();
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ user: session?.user ?? null, session, loading, isAdmin, adminLoading }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
