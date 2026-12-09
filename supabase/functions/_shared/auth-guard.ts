import { createClient } from "npm:@supabase/supabase-js@2";

export interface AuthUser {
  id: string;
  email: string | undefined;
}

const ALLOWED_ORIGINS = new Set([
  "https://app.buildwithmoxiemo.com",
  "https://buildwithmoxiemo.com",
  "https://www.buildwithmoxiemo.com",
]);

export function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allowedOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "https://app.buildwithmoxiemo.com";
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
}

/**
 * Verifies the JWT from the Authorization header and returns the authenticated user.
 * Returns null if the token is missing, invalid, or expired.
 * Use this at the top of every edge function that calls Claude, Stripe, or writes data.
 */
export async function requireAuth(req: Request): Promise<AuthUser | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;

  const token = authHeader.replace("Bearer ", "");

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: `Bearer ${token}` } } }
  );

  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;

  return { id: user.id, email: user.email };
}

export function unauthorizedResponse(corsHeaders?: Record<string, string>): Response {
  const headers = corsHeaders ?? {
    "Access-Control-Allow-Origin": "https://app.buildwithmoxiemo.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
  return new Response(JSON.stringify({ error: "Unauthorized" }), {
    status: 401,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
