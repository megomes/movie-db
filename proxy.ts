import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/auth/server";

/**
 * Renova a sessão do Supabase a cada navegação e manda para o login quem não tem sessão.
 * A lista de e-mails permitidos é checada em lib/session.ts (requireUser).
 */
export default async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list) {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  if (data.user) return response;

  const url = request.nextUrl.clone();
  url.pathname = "/auth/sign-in";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    // Tudo, menos login (e o callback dele em /auth/), APIs públicas, assets e arquivos do PWA
    "/((?!api/cron|api/launcher|auth|sem-acesso|_next/static|_next/image|icon|apple-icon|icons|manifest.webmanifest|sw.js).*)",
  ],
};
