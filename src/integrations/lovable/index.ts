// Stub — Lovable auth SDK removed. Use supabase.auth directly.
export const lovable = {
  auth: {
    signInWithOAuth: async (_provider: string, _opts?: unknown) => {
      throw new Error("Use supabase.auth.signInWithOAuth instead");
    },
  },
};
