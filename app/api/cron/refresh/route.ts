import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db, items, profiles, type Availability, type Item } from "@/lib/db";
import { computeScore } from "@/lib/enrich";
import { notifyUser, type PushPayload } from "@/lib/push";
import { igdbRelease, steamRelease, tmdbRelease, type Release } from "@/lib/release";
import { hasFitgirlCatalog, reconcileItemsWithFitgirl, syncFitgirlCatalog } from "@/lib/sources/fitgirl";
import { getSteamApp, getSteamPrice, igdb } from "@/lib/sources/igdb";
import { getOmdbRatings } from "@/lib/sources/omdb";
import { getTmdbProviders } from "@/lib/sources/tmdb";

export const maxDuration = 300;

const WEEK = 7 * 86_400_000;
const streamIds = (a: Availability) => new Set([...(a.flatrate ?? []), ...(a.free ?? []), ...(a.ads ?? [])].map((p) => p.id));

// Roda 1x por dia (vercel.json). Atualiza onde assistir, notas e preços; avisa por push o que mudou.
export async function GET(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  // Itens "vistos" não são mais apagados: ficam no histórico (/vistos)

  const people = await db.select().from(profiles);
  const news = new Map<string, { item: Item; text: string }[]>();
  const push = (userId: string, item: Item, text: string) => news.set(userId, [...(news.get(userId) ?? []), { item, text }]);

  // Filmes e séries: provedores no BR (diário) e notas do OMDb (semanal)
  const av = await db
    .select()
    .from(items)
    .where(and(isNull(items.doneAt), inArray(items.kind, ["movie", "series"]), isNotNull(items.tmdbId)));
  let avUpdated = 0;
  for (const it of av) {
    try {
      const availability = await getTmdbProviders(it.kind as "movie" | "series", it.tmdbId!);
      const before = streamIds(it.availability);
      const after = streamIds(availability);
      // Só avisa o dono do item, e só sobre serviços que ele assina
      for (const p of people.filter((x) => x.userId === it.ownerId)) {
        const arrived = [...after].find((id) => !before.has(id) && p.providerIds.includes(id));
        if (arrived) {
          const name = [...(availability.flatrate ?? []), ...(availability.free ?? []), ...(availability.ads ?? [])].find((x) => x.id === arrived)?.name;
          push(p.userId, it, `${it.title} chegou no ${name}`);
        }
      }
      const update: Partial<Item> = { availability };
      if (it.imdbId && (!it.enrichedAt || Date.now() - it.enrichedAt.getTime() > WEEK)) {
        const ratings = { ...it.ratings, ...(await getOmdbRatings(it.imdbId)) };
        Object.assign(update, { ratings, score: computeScore(it.kind, ratings), enrichedAt: new Date() });
      }
      await db.update(items).set(update).where(eq(items.id, it.id));
      avUpdated++;
    } catch (err) {
      console.error("refresh av", it.title, err);
    }
  }

  // Jogos: preço na Steam; avisa quando entra em promoção forte
  const games = await db
    .select()
    .from(items)
    .where(and(isNull(items.doneAt), eq(items.kind, "game"), isNotNull(items.steamAppId)));
  let gamesUpdated = 0;
  for (const it of games) {
    try {
      const price = await getSteamPrice(it.steamAppId!);
      const was = it.steamPrice?.discountPercent ?? 0;
      if (price && price.discountPercent >= 50 && was < 50) {
        push(it.ownerId, it, `${it.title} está -${price.discountPercent}% na Steam (${price.formatted})`);
      }
      await db.update(items).set({ steamPrice: price }).where(eq(items.id, it.id));
      gamesUpdated++;
    } catch (err) {
      console.error("refresh steam", it.title, err);
    }
  }

  // Lançamentos: atualiza a data do que ainda não saiu e avisa no dia em que sai
  const waiting = await db.select().from(items).where(and(isNull(items.doneAt), eq(items.awaitingRelease, true)));
  const today = new Date().toISOString().slice(0, 10);
  const gameIds = [...new Set(waiting.filter((i) => i.kind === "game" && i.igdbId).map((i) => i.igdbId!))];
  const igdbRel = new Map<number, Release>();
  for (let i = 0; i < gameIds.length; i += 500) {
    try {
      const got = await igdb<{ id: number; first_release_date?: number; release_dates?: { date?: number; human?: string; date_format?: number }[] }[]>(
        "games",
        `fields first_release_date,release_dates.date,release_dates.human,release_dates.date_format; where id = (${gameIds.slice(i, i + 500).join(",")}); limit 500;`,
      );
      for (const g of got) igdbRel.set(g.id, igdbRelease(g.first_release_date, g.release_dates));
    } catch (err) {
      console.error("refresh release igdb", err);
    }
  }
  let released = 0;
  for (const it of waiting) {
    try {
      let r: Release | undefined;
      if (it.kind === "game" && it.igdbId) r = igdbRel.get(it.igdbId);
      // Só da Steam (DLC ou jogo que o IGDB ainda não tem): data pela loja
      else if (it.kind === "game" && it.steamAppId) {
        const app = await getSteamApp(it.steamAppId);
        if (app) r = steamRelease(app.release_date);
      }
      else if ((it.kind === "movie" || it.kind === "series") && it.tmdbId) {
        const res = await fetch(`https://api.themoviedb.org/3/${it.kind === "movie" ? "movie" : "tv"}/${it.tmdbId}`, {
          headers: { Authorization: `Bearer ${process.env.TMDB_READ_ACCESS_TOKEN}` },
        });
        if (res.ok) {
          const d = (await res.json()) as { release_date?: string; first_air_date?: string; status?: string };
          r = tmdbRelease(d.release_date || d.first_air_date, d.status);
        }
      }
      if (!r) continue;
      const wasOut = !!it.releaseDate && it.releaseDate <= today;
      if (r.releaseDate !== it.releaseDate || r.releaseLabel !== it.releaseLabel) {
        await db.update(items).set({ releaseDate: r.releaseDate, releaseLabel: r.releaseLabel }).where(eq(items.id, it.id));
      }
      if (!wasOut && r.releaseDate && r.releaseDate <= today) {
        push(it.ownerId, it, `${it.title} foi lançado!`);
        released++;
      }
    } catch (err) {
      console.error("refresh release", it.title, err);
    }
  }

  // FitGirl Repacks: sincronização incremental do catálogo + de/para dos jogos; avisa quando sai lá
  let fitgirlSynced = 0;
  let fitgirlNew = 0;
  try {
    if (await hasFitgirlCatalog()) {
      const fgSync = await syncFitgirlCatalog({ full: false, maxPages: 10, delayMs: 200 });
      fitgirlSynced = fgSync.synced;
      const rec = await reconcileItemsWithFitgirl({ markNew: true });
      for (const { item } of rec.newlyAvailable) {
        push(item.ownerId, item, `${item.title} saiu na FitGirl!`);
        fitgirlNew++;
      }
    }
  } catch (err) {
    console.error("refresh fitgirl", err);
  }

  let sent = 0;
  for (const [userId, list] of news) {
    const payload: PushPayload =
      list.length === 1
        ? { title: "Novidade na sua lista", body: list[0].text, url: `/item/${list[0].item.id}`, image: list[0].item.backdropUrl }
        : { title: `${list.length} novidades na sua lista`, body: list.slice(0, 3).map((n) => n.text).join(" · "), url: "/" };
    sent += (await notifyUser(userId, payload)).sent;
  }

  return Response.json({ avUpdated, gamesUpdated, released, fitgirlSynced, fitgirlNew, notifications: sent });
}
