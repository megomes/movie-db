import { revalidatePath } from "next/cache";
import { launcherUser } from "@/lib/launcher";
import { notifyUser, type PushPayload } from "@/lib/push";
import { hasFitgirlCatalog, reconcileItemsWithFitgirl, syncFitgirlCatalog } from "@/lib/sources/fitgirl";

// Sincronização incremental do FitGirl Repacks disparada pelo app do Windows (Backlog Launcher).
export const maxDuration = 180;

export async function POST(req: Request) {
  const userId = await launcherUser(req);
  if (!userId) return Response.json({ error: "token inválido" }, { status: 401 });

  if (!(await hasFitgirlCatalog())) {
    return Response.json({ ok: false, error: "Catálogo FitGirl ainda não inicializado" }, { status: 503 });
  }

  const fgSync = await syncFitgirlCatalog({ full: false, maxPages: 10, delayMs: 200 });
  const rec = await reconcileItemsWithFitgirl({ markNew: true });

  // Notifica por push se algum jogo do backlog acabou de sair na FitGirl
  const byOwner = new Map<string, typeof rec.newlyAvailable>();
  for (const entry of rec.newlyAvailable) {
    byOwner.set(entry.item.ownerId, [...(byOwner.get(entry.item.ownerId) ?? []), entry]);
  }
  for (const [ownerId, list] of byOwner) {
    const payload: PushPayload =
      list.length === 1
        ? {
            title: "Novidade na FitGirl",
            body: `${list[0].item.title} saiu na FitGirl!`,
            url: `/item/${list[0].item.id}`,
            image: list[0].item.backdropUrl,
          }
        : {
            title: `${list.length} jogos saíram na FitGirl`,
            body: list
              .slice(0, 3)
              .map((n) => n.item.title)
              .join(" · "),
            url: "/lista?k=game&fitgirl=1",
          };
    await notifyUser(ownerId, payload).catch(() => {});
  }

  if (fgSync.synced > 0 || rec.newlyAvailable.length > 0) {
    revalidatePath("/", "layout");
  }

  return Response.json({
    ok: true,
    synced: fgSync.synced,
    checked: rec.checked,
    matched: rec.matched,
    newlyAvailable: rec.newlyAvailable.length,
    updatedAt: new Date().toISOString(),
  });
}
