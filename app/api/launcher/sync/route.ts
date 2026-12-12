import { revalidatePath } from "next/cache";
import { launcherUser, saveSteamId, syncInstalled, type LocalGame } from "@/lib/launcher";

// O app do Windows manda a lista do que está instalado no PC e recebe capa, jogo do IGDB e status no backlog
export const maxDuration = 120;

export async function POST(req: Request) {
  const userId = await launcherUser(req);
  if (!userId) return Response.json({ error: "token inválido" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { games?: LocalGame[]; steamId?: string } | null;
  if (!body || !Array.isArray(body.games)) return Response.json({ error: "games obrigatório" }, { status: 400 });
  if (body.steamId) await saveSteamId(userId, body.steamId);
  const games = await syncInstalled(userId, body.games);
  revalidatePath("/", "layout");
  return Response.json({ games });
}
