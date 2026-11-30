import { createServerClient } from "@supabase/ssr";
import { sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/lib/db";

// Login com Google pelo Supabase Auth (projeto master-arm, compartilhado com outros apps).
// Antes era o Neon Auth. Os dados continuam com o id de usuário antigo: a tabela app_users
// liga o e-mail ao id que já está nos itens. Conta nova (sem vínculo) usa o id do Supabase.
// Quem pode entrar continua sendo decidido por ALLOWED_EMAILS (lib/session.ts).

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server Components não gravam cookie; o proxy renova a sessão.
        }
      },
    },
  });
}

async function linkedUserId(email: string): Promise<string | null> {
  const res = await db.execute<{ user_id: string }>(sql`select user_id from app_users where lower(email) = lower(${email})`);
  return res.rows[0]?.user_id ?? null;
}

export interface Session {
  user: { id: string; email: string; name: string; image: string | null };
}

export const auth = {
  /** Mesma forma que o Neon Auth devolvia: { data: { user } } ou { data: null }. */
  async getSession(): Promise<{ data: Session | null }> {
    const supabase = await supabaseServer();
    const { data } = await supabase.auth.getUser();
    const user = data.user;
    if (!user?.email) return { data: null };
    const meta = user.user_metadata ?? {};
    return {
      data: {
        user: {
          id: (await linkedUserId(user.email)) ?? user.id,
          email: user.email,
          name: (meta.full_name as string | undefined) ?? (meta.name as string | undefined) ?? user.email,
          image: (meta.avatar_url as string | undefined) ?? (meta.picture as string | undefined) ?? null,
        },
      },
    };
  },
};
