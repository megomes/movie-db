"use client";

import { createBrowserClient } from "@supabase/ssr";

// Supabase Auth no navegador. `authClient` mantém a mesma forma que o cliente do Neon Auth
// tinha (signIn.social e signOut), para os componentes não mudarem.
export const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
);

export const authClient = {
  signIn: {
    async social({ provider }: { provider: "google"; callbackURL?: string }) {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      return { error };
    },
  },
  async signOut() {
    return supabase.auth.signOut();
  },
};
