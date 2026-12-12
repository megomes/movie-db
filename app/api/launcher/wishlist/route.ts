import { revalidatePath } from "next/cache";
import { importSteamWishlist, launcherUser } from "@/lib/launcher";

// Importa a lista de desejos pública da Steam para o backlog (o app do Windows chama uma vez por dia)
export const maxDuration = 300;

export async function POST(req: Request) {
  const userId = await launcherUser(req);
  if (!userId) return Response.json({ error: "token inválido" }, { status: 401 });
  const result = await importSteamWishlist(userId);
  if (result.ok && result.added.length) revalidatePath("/", "layout");
  return Response.json(result);
}
