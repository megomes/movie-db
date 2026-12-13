import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, items, launcherTokens, profiles, switchGames } from "@/lib/db";
import { enrich, pickMatch } from "@/lib/enrich";
import { getIgdbScreenshots, getSteamApp, igdb, img, searchIgdb, type SteamApp } from "@/lib/sources/igdb";
import { releaseFields, steamRelease } from "@/lib/release";

// App do Windows (Backlog Launcher): ele lê o que está instalado no PC e manda para cá.
// Autentica com um token pessoal criado em /launcher/conectar (só o hash fica no banco).

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const allowed = () =>
  (process.env.ALLOWED_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

export async function createLauncherToken(userId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.insert(launcherTokens).values({ tokenHash: hash(token), userId });
  return token;
}

export async function launcherUser(req: Request): Promise<string | null> {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const [row] = await db
    .select({ userId: launcherTokens.userId, email: profiles.email })
    .from(launcherTokens)
    .innerJoin(profiles, eq(profiles.userId, launcherTokens.userId))
    .where(eq(launcherTokens.tokenHash, hash(m[1])));
  if (!row || !allowed().includes(row.email.toLowerCase())) return null;
  await db.update(launcherTokens).set({ lastUsedAt: new Date() }).where(eq(launcherTokens.tokenHash, hash(m[1])));
  return row.userId;
}

export type LocalGame = { key: string; title: string; source: "steam" | "xbox" | "pasta"; sizeMb: number; steamAppId?: string };
export type SyncedGame = {
  key: string;
  igdbId: number | null;
  title: string;
  coverUrl: string | null;
  screenshots: string[];
  backlog: { itemId: string; done: boolean; pinned: boolean } | null;
};

// IGDB: jogo de cada app da Steam (uid = appid)
async function igdbBySteam(appIds: string[]) {
  const out = new Map<string, number>();
  for (let i = 0; i < appIds.length; i += 50) {
    const chunk = appIds.slice(i, i + 50);
    const rows = await igdb<{ game: number; uid: string }[]>(
      "external_games",
      `fields game,uid; where external_game_source = 1 & uid = (${chunk.map((u) => `"${u}"`).join(",")}); limit 500;`,
    );
    for (const r of rows) if (!out.has(r.uid)) out.set(r.uid, r.game);
  }
  return out;
}

async function igdbCovers(ids: number[]) {
  const out = new Map<number, { name: string; cover: string | null }>();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const rows = await igdb<{ id: number; name: string; cover?: { image_id: string } }[]>(
      "games",
      `fields name,cover.image_id; where id = (${chunk.join(",")}); limit 500;`,
    );
    for (const r of rows) out.set(r.id, { name: r.name, cover: img(r.cover?.image_id, "cover_big_2x") });
  }
  return out;
}

// Nome da pasta/pacote vira jogo do IGDB; só aceita quando a escolha é confiável
async function igdbByName(title: string, loose = false) {
  const clean = title.replace(/[™®©]/g, "").replace(/\s*[-:]\s*(complete|definitive|goty|game of the year)\b.*$/i, "").replace(/\s+/g, " ").trim();
  const cands = await searchIgdb(clean).catch(() => []);
  const { best, confident } = pickMatch("game", clean, cands, { myPlatforms: ["PC"] });
  // Para arte vale o melhor candidato da busca (uma capa parecida é melhor que nenhuma)
  return best && (confident || loose) ? Number(best.externalId) : null;
}

const MAX_NEW_SEARCHES = 40;

export async function syncInstalled(userId: string, games: LocalGame[]): Promise<SyncedGame[]> {
  const list = games.filter((g) => g.key && g.title?.trim()).slice(0, 2000);
  const existing = await db
    .select()
    .from(switchGames)
    .where(and(eq(switchGames.ownerId, userId), eq(switchGames.platform, "pc")));
  const byKey = new Map(existing.filter((r) => r.launcherKey).map((r) => [r.launcherKey!, r]));

  // 1) igdbId de cada jogo: o que já estava registrado, depois Steam (exato), depois busca por nome
  const igdbOf = new Map<string, number | null>();
  for (const g of list) {
    const row = byKey.get(g.key);
    if (row?.igdbId) igdbOf.set(g.key, row.igdbId);
  }
  const steamTodo = list.filter((g) => !igdbOf.has(g.key) && g.steamAppId);
  if (steamTodo.length) {
    const map = await igdbBySteam(steamTodo.map((g) => g.steamAppId!));
    for (const g of steamTodo) if (map.has(g.steamAppId!)) igdbOf.set(g.key, map.get(g.steamAppId!)!);
  }
  let searches = 0;
  for (const g of list) {
    if (igdbOf.has(g.key) || searches >= MAX_NEW_SEARCHES) continue;
    // Já tentado antes sem sucesso (linha sem igdbId): não busca de novo a cada sync
    if (byKey.has(g.key)) continue;
    searches++;
    igdbOf.set(g.key, await igdbByName(g.title));
  }

  // 2) Capa, nome oficial e screenshots só para os jogos novos (os antigos já têm)
  const fresh = [...new Set(list.map((g) => igdbOf.get(g.key)).filter((id): id is number => !!id && !existing.some((r) => r.igdbId === id && r.coverUrl)))];
  const [covers, shots] = await Promise.all([igdbCovers(fresh), getIgdbScreenshots(fresh, 6).catch(() => new Map<number, string[]>())]);

  // 3) Grava: um registro por jogo instalado (os sem igdbId ficam guardados para não buscar de novo)
  const seen = new Set<number>();
  for (const g of list) {
    const id = igdbOf.get(g.key) ?? null;
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    const old = byKey.get(g.key) ?? (id ? existing.find((r) => r.igdbId === id) : undefined);
    const meta = id ? covers.get(id) : undefined;
    const values = {
      title: meta?.name ?? old?.title ?? g.title.trim(),
      sizeMb: Math.max(1, Math.round(g.sizeMb || old?.sizeMb || 1)),
      igdbId: id,
      coverUrl: meta?.cover ?? old?.coverUrl ?? null,
      screenshots: (id && shots.get(id)) || old?.screenshots || [],
      launcherKey: g.key,
    };
    if (old) await db.update(switchGames).set(values).where(eq(switchGames.id, old.id));
    else
      await db
        .insert(switchGames)
        .values({ ownerId: userId, platform: "pc", ...values })
        .onConflictDoUpdate({ target: [switchGames.ownerId, switchGames.platform, switchGames.title], set: values });
  }

  // 4) O que o app tinha registrado e não está mais no PC sai (os registrados à mão ficam)
  const keys = new Set(list.map((g) => g.key));
  const gone = existing.filter((r) => r.launcherKey && !keys.has(r.launcherKey)).map((r) => r.id);
  if (gone.length) await db.delete(switchGames).where(inArray(switchGames.id, gone));

  // 5) Resposta: dados de cada jogo + se está no backlog
  const rows = await db
    .select()
    .from(switchGames)
    .where(and(eq(switchGames.ownerId, userId), eq(switchGames.platform, "pc"), isNotNull(switchGames.launcherKey)));
  const ids = rows.map((r) => r.igdbId).filter((x): x is number => !!x);
  const backlog = ids.length
    ? await db
        .select({ id: items.id, igdbId: items.igdbId, doneAt: items.doneAt, pinned: items.pinned })
        .from(items)
        .where(and(eq(items.ownerId, userId), inArray(items.igdbId, ids)))
    : [];
  const rowByKey = new Map(rows.map((r) => [r.launcherKey!, r]));
  return list.map((g) => {
    const r = rowByKey.get(g.key) ?? rows.find((x) => x.igdbId && x.igdbId === igdbOf.get(g.key));
    const b = r?.igdbId ? backlog.find((x) => x.igdbId === r.igdbId) : undefined;
    return {
      key: g.key,
      igdbId: r?.igdbId ?? null,
      title: r?.igdbId ? r.title : g.title,
      coverUrl: r?.coverUrl ?? null,
      screenshots: r?.screenshots ?? [],
      backlog: b ? { itemId: b.id, done: !!b.doneAt, pinned: b.pinned } : null,
    };
  });
}

// ---------- Lista de desejos da Steam ----------

export async function saveSteamId(userId: string, steamId: string) {
  if (!/^\d{17}$/.test(steamId)) return;
  await db.update(profiles).set({ steamId }).where(and(eq(profiles.userId, userId), sql`${profiles.steamId} is distinct from ${steamId}`));
}

// Aceita SteamID64, link do perfil (/profiles/123 ou /id/nome) ou o nome personalizado
export async function resolveSteamId(input: string): Promise<string | null> {
  const s = input.trim();
  const id = /(\d{17})/.exec(s)?.[1];
  if (id) return id;
  const vanity = /\/id\/([^/?#]+)/.exec(s)?.[1] ?? (/^[\w-]{2,32}$/.test(s) ? s : null);
  if (!vanity) return null;
  const xml = await fetch(`https://steamcommunity.com/id/${encodeURIComponent(vanity)}?xml=1`).then((r) => r.text()).catch(() => "");
  return /<steamID64>(\d{17})<\/steamID64>/.exec(xml)?.[1] ?? null;
}

type WishItem = { appid: number; priority?: number; date_added?: number };

// appIds: lista vinda do app do Windows logado na Steam (funciona com a lista privada).
// Sem ela, usa a API pública (só funciona se a lista for pública).
export async function importSteamWishlist(userId: string, max = 25, appIds?: string[]) {
  let wish: WishItem[];
  if (appIds) {
    wish = appIds.filter((a) => /^\d+$/.test(a)).map((a) => ({ appid: Number(a) }));
  } else {
    const [p] = await db.select({ steamId: profiles.steamId }).from(profiles).where(eq(profiles.userId, userId));
    if (!p?.steamId) return { ok: false as const, reason: "sem-steam" as const };
    const res = await fetch(`https://api.steampowered.com/IWishlistService/GetWishlist/v1/?steamid=${p.steamId}`);
    if (!res.ok) return { ok: false as const, reason: "steam-fora" as const };
    wish = ((await res.json()) as { response?: { items?: WishItem[] } }).response?.items ?? [];
  }
  await db.update(profiles).set({ steamWishlistAt: new Date() }).where(eq(profiles.userId, userId));
  if (!wish.length) return { ok: true as const, total: 0, added: [] as string[], pending: 0 };

  // O que já está no backlog (por app da Steam ou pelo jogo do IGDB), visto ou não, fica de fora
  const mine = await db
    .select({ steamAppId: items.steamAppId, igdbId: items.igdbId })
    .from(items)
    .where(and(eq(items.ownerId, userId), eq(items.kind, "game")));
  const haveSteam = new Set(mine.map((m) => m.steamAppId).filter(Boolean));
  const haveIgdb = new Set(mine.map((m) => m.igdbId).filter(Boolean));
  const todo = wish
    .sort((a, b) => (a.priority ?? 9999) - (b.priority ?? 9999))
    .map((w) => String(w.appid))
    .filter((a) => !haveSteam.has(a));
  const map = await igdbBySteam(todo);
  // Sem ligação Steam -> IGDB (jogo novo, edição "Complete", DLC...): procura o jogo pelo nome da loja;
  // se o IGDB ainda não tem (DLC ou lançamento muito novo), entra com os dados da própria Steam
  const steamOnly: { appId: string; app: SteamApp }[] = [];
  for (const a of todo.filter((x) => !map.has(x)).slice(0, 20)) {
    try {
      const app = await getSteamApp(a);
      if (!app || (app.type !== "game" && app.type !== "dlc")) continue;
      // DLC não passa pela busca por nome: ela acharia o jogo base
      const id = app.type === "game" ? await igdbByName(app.name) : null;
      if (id) map.set(a, id);
      else steamOnly.push({ appId: a, app });
    } catch {
      // segue sem esse
    }
  }
  const toAdd = todo.map((a) => map.get(a)).filter((id): id is number => !!id && !haveIgdb.has(id));
  const unique = [...new Set(toAdd)];

  const added: string[] = [];
  for (const id of unique.slice(0, max)) {
    try {
      const data = await enrich("game", String(id));
      await db.insert(items).values({ title: "", ...data, kind: "game", ownerId: userId, source: "steam-wishlist", matchStatus: "matched", myPlatforms: ["PC"] });
      added.push(data.title ?? String(id));
    } catch {
      // um jogo com problema no IGDB não impede os outros
    }
  }
  for (const { appId, app } of steamOnly) {
    try {
      // Capa em pé: a do próprio item; DLC sem capa usa a do jogo base; senão, a arte deitada da loja
      const portraitOf = (id: string) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900_2x.jpg`;
      let portrait: string | null = portraitOf(appId);
      if (!(await fetch(portrait, { method: "HEAD" })).ok) {
        portrait = null;
        const base = app.fullgame?.appid;
        if (base) {
          const baseId = (await igdbBySteam([base])).get(base);
          const [g] = baseId ? await igdb<{ cover?: { image_id: string } }[]>("games", `fields cover.image_id; where id = ${baseId};`) : [];
          portrait = img(g?.cover?.image_id, "cover_big_2x");
          if (!portrait && (await fetch(portraitOf(base), { method: "HEAD" })).ok) portrait = portraitOf(base);
        }
      }
      const hasPortrait = !!portrait;
      const rel = steamRelease(app.release_date);
      await db.insert(items).values({
        kind: "game",
        title: app.name,
        steamAppId: appId,
        year: rel.releaseDate ? Number(rel.releaseDate.slice(0, 4)) : null,
        ...releaseFields(rel),
        coverUrl: hasPortrait ? portrait : (app.header_image ?? null),
        backdropUrl: app.background_raw ?? app.header_image ?? null,
        overview: app.short_description ?? null,
        platforms: ["PC"],
        myPlatforms: ["PC"],
        ownerId: userId,
        source: "steam-wishlist",
        matchStatus: "matched",
      });
      added.push(app.name);
    } catch {
      // segue sem esse
    }
  }
  return { ok: true as const, total: wish.length, added, pending: Math.max(0, unique.length - max) };
}

// ---------- Arte dos jogos (capa, fundo, logo) só do IGDB ----------

export type ArtQuery = { key: string; title: string; steamAppId?: string | null };
export type Art = { key: string; igdbId: number | null; title: string | null; cover: string | null; hero: string | null; logo: string | null; screenshots: string[] };

type ArtGame = {
  id: number;
  name: string;
  cover?: { image_id: string };
  artworks?: { image_id: string; alpha_channel?: boolean; width?: number; height?: number; artwork_type?: number }[];
  screenshots?: { image_id: string }[];
};

const artCache = new Map<string, Art>();

export async function gameArt(list: ArtQuery[]): Promise<Art[]> {
  const todo = list.filter((g) => g.key && g.title && !artCache.has(g.key)).slice(0, 400);
  const igdbOf = new Map<string, number | null>();
  const steam = todo.filter((g) => g.steamAppId);
  if (steam.length) {
    const map = await igdbBySteam(steam.map((g) => g.steamAppId!));
    for (const g of steam) if (map.has(g.steamAppId!)) igdbOf.set(g.key, map.get(g.steamAppId!)!);
  }
  let searches = 0;
  for (const g of todo) {
    if (igdbOf.has(g.key) || searches >= 80) continue;
    searches++;
    igdbOf.set(g.key, await igdbByName(g.title, true));
  }
  const ids = [...new Set([...igdbOf.values()].filter((x): x is number => !!x))];
  const games = new Map<number, ArtGame>();
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await igdb<ArtGame[]>(
      "games",
      `fields name,cover.image_id,artworks.image_id,artworks.alpha_channel,artworks.width,artworks.height,artworks.artwork_type,screenshots.image_id; where id = (${ids.slice(i, i + 100).join(",")}); limit 500;`,
    );
    for (const r of rows) games.set(r.id, r);
  }
  const ART_PREF = [2, 1, 4, 3];
  const out = new Map<string, Art>();
  for (const g of todo) {
    const id = igdbOf.get(g.key) ?? null;
    if (!igdbOf.has(g.key)) continue; // não buscado ainda (limite): tenta na próxima
    const d = id ? games.get(id) : undefined;
    const scenic = (d?.artworks ?? [])
      .filter((a) => !a.alpha_channel && (a.width ?? 0) >= 1200 && (a.width ?? 0) / (a.height ?? 1) >= 1.4)
      .sort((a, b) => (ART_PREF.indexOf(a.artwork_type ?? 1) + 9) % 9 - (ART_PREF.indexOf(b.artwork_type ?? 1) + 9) % 9);
    const logo = d?.artworks?.find((a) => a.alpha_channel && a.artwork_type === 5) ?? d?.artworks?.find((a) => a.alpha_channel && a.artwork_type === 7);
    const heroId = scenic[0]?.image_id ?? d?.screenshots?.[0]?.image_id;
    const art: Art = {
      key: g.key,
      igdbId: id,
      title: d?.name ?? null,
      cover: img(d?.cover?.image_id, "cover_big_2x"),
      hero: img(heroId, "1080p"),
      logo: logo ? `https://images.igdb.com/igdb/image/upload/t_logo_med/${logo.image_id}.png` : null,
      screenshots: (d?.screenshots ?? []).slice(0, 6).map((s) => img(s.image_id, "1080p")!),
    };
    out.set(g.key, art);
    // Só guarda o que achou com capa: o que faltou é procurado de novo na próxima vez (o IGDB pode ter atualizado)
    if (art.cover) artCache.set(g.key, art);
  }
  return list.map((g) => artCache.get(g.key) ?? out.get(g.key)).filter((x): x is Art => !!x);
}

// Jogos do backlog (não zerados) que existem na Steam: o app do Windows põe na lista de desejos os que entrarem
export async function backlogSteamApps(userId: string) {
  const rows = await db
    .select({ steamAppId: items.steamAppId, title: items.title })
    .from(items)
    .where(and(eq(items.ownerId, userId), eq(items.kind, "game"), isNotNull(items.steamAppId), sql`${items.doneAt} is null`));
  return rows.filter((r) => r.steamAppId).map((r) => ({ appId: r.steamAppId!, title: r.title }));
}

// appids da Steam dos jogos instalados no PC (de qualquer loja): saem da lista de desejos
export async function installedSteamApps(userId: string) {
  const rows = await db
    .select({ igdbId: switchGames.igdbId })
    .from(switchGames)
    .where(and(eq(switchGames.ownerId, userId), eq(switchGames.platform, "pc"), isNotNull(switchGames.igdbId)));
  const ids = [...new Set(rows.map((r) => r.igdbId!))];
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += 100) {
    const got = await igdb<{ uid: string }[]>("external_games", `fields uid; where external_game_source = 1 & game = (${ids.slice(i, i + 100).join(",")}); limit 500;`);
    for (const g of got) out.add(g.uid);
  }
  return [...out];
}
