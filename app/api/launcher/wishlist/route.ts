import { revalidatePath } from "next/cache";
import { backlogSteamApps, importSteamWishlist, installedSteamApps, launcherUser } from "@/lib/launcher";

// Lista de desejos da Steam <-> backlog. O app do Windows manda os appids novos da lista (logado na Steam)
// e recebe os jogos do backlog que estão na Steam (para pôr na lista) e os instalados no PC (para tirar).
export const maxDuration = 300;

export async function POST(req: Request) {
  const userId = await launcherUser(req);
  if (!userId) return Response.json({ error: "token inválido" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { appIds?: string[] } | null;
  const appIds = Array.isArray(body?.appIds) ? body.appIds.map(String).slice(0, 5000) : undefined;
  const result = await importSteamWishlist(userId, 40, appIds);
  if (result.ok && result.added.length) revalidatePath("/", "layout");
  const [backlog, installed] = await Promise.all([backlogSteamApps(userId), installedSteamApps(userId).catch(() => [])]);
  return Response.json({ ...result, backlog, installed });
}
