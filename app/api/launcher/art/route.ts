import { gameArt, type ArtQuery } from "@/lib/launcher";

// Capa, fundo e logo (IGDB) dos jogos instalados no PC. Não precisa de login: só devolve arte pública do IGDB.
export const maxDuration = 120;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { games?: ArtQuery[] } | null;
  if (!body || !Array.isArray(body.games)) return Response.json({ error: "games obrigatório" }, { status: 400 });
  const games = body.games
    .slice(0, 400)
    .map((g) => ({ key: String(g.key ?? "").slice(0, 300), title: String(g.title ?? "").slice(0, 200), steamAppId: g.steamAppId ? String(g.steamAppId).replace(/\D/g, "").slice(0, 12) : null }));
  return Response.json({ art: await gameArt(games) });
}
