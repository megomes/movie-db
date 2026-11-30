import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/auth/server";

// Atrás de proxy (Cloud Run), o Next em standalone monta request.nextUrl com o endereço
// interno (0.0.0.0:8080); o domínio público vem nos cabeçalhos.
function publicOrigin(request: NextRequest) {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host || host.startsWith("0.0.0.0") || host.startsWith("localhost:8080")) return request.nextUrl.origin;
  const proto = request.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto.split(",")[0].trim()}://${host}`;
}

/** Volta do Google pelo Supabase Auth: troca o código pela sessão e entra no app. */
export async function GET(request: NextRequest) {
  const origin = publicOrigin(request);
  const code = request.nextUrl.searchParams.get("code");
  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}/`);
    console.error("auth/callback: exchangeCodeForSession falhou:", error.name, error.message);
  }
  return NextResponse.redirect(`${origin}/auth/sign-in`);
}
