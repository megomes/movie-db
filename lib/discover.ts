import "server-only";
import { unstable_cache } from "next/cache";
import { GAME_TYPES, igdb, img } from "@/lib/sources/igdb";
import { and, asc, eq } from "drizzle-orm";
import { db, metacriticLists } from "@/lib/db";

import { INCREMENTAL_TIERS, type IncrementalEntry } from "@/lib/incremental";
import { exclusiveOf, PERIODS, platformOf, type DiscoverGame, type DiscoverGroup, type ListId, type PeriodId, type PlatformId } from "@/lib/discover-lists";

export * from "@/lib/discover-lists";

type Raw = {
  id: number;
  name: string;
  first_release_date?: number;
  cover?: { image_id: string };
  screenshots?: { image_id: string }[];
  total_rating?: number;
  total_rating_count?: number;
  genres?: { name: string }[];
  platforms?: number[];
  game_type?: number;
  version_parent?: { platforms?: number[] };
  parent_game?: { platforms?: number[]; parent_game?: { platforms?: number[] } };
};

const FIELDS = "fields name,first_release_date,cover.image_id,screenshots.image_id,total_rating,total_rating_count,genres.name,platforms,game_type,version_parent.platforms,parent_game.platforms,parent_game.parent_game.platforms";
const POPULARITY = { visits: 1, wantToPlay: 2 } as const;
const LIMIT = 100;
// Cada grupo dos "Melhores" mostra no máximo isso; os cortados podem aparecer no grupo seguinte
const PER_GROUP = 60;

function toGame(g: Raw): DiscoverGame {
  const ts = g.first_release_date;
  return {
    igdbId: g.id,
    title: g.name,
    year: ts ? new Date(ts * 1000).getUTCFullYear() : null,
    releaseDate: ts ? new Date(ts * 1000).toISOString() : null,
    coverUrl: img(g.cover?.image_id, "cover_big_2x"),
    screenshots: (g.screenshots ?? []).slice(0, 8).map((s) => img(s.image_id, "screenshot_big")!),
    rating: g.total_rating ? Math.round(g.total_rating) : null,
    ratingCount: g.total_rating_count ?? 0,
    genres: (g.genres ?? []).map((x) => x.name),
    exclusive: exclusiveOf(g),
  };
}

// Popularidade no IGDB é de todas as plataformas: pega os mais populares e fica com os da plataforma, na mesma ordem
async function byPopularity(platform: number, type: number) {
  const order = new Map<number, number>();
  for (let page = 0; page < 4 && order.size < 1500; page++) {
    const rows = await igdb<{ game_id: number }[]>("popularity_primitives", `fields game_id; where popularity_type = ${type}; sort value desc; limit 500; offset ${page * 500};`);
    for (const r of rows) if (!order.has(r.game_id)) order.set(r.game_id, order.size);
    if (rows.length < 500) break;
  }
  const ids = [...order.keys()];
  const out: Raw[] = [];
  for (let i = 0; i < ids.length && out.length < LIMIT * 2; i += 500) {
    out.push(...(await igdb<Raw[]>("games", `${FIELDS}; where id = (${ids.slice(i, i + 500).join(",")}) & platforms = (${platform}) & game_type = ${GAME_TYPES}; limit 500;`)));
  }
  return out.sort((a, b) => order.get(a.id)! - order.get(b.id)!).slice(0, LIMIT);
}

async function fetchList(platformId: PlatformId, id: ListId, period: PeriodId = "todos"): Promise<DiscoverGame[]> {
  const now = Math.floor(Date.now() / 1000);
  const platform = platformOf(platformId).igdb;
  const where = `platforms = (${platform}) & game_type = ${GAME_TYPES}`;
  let rows: Raw[];
  switch (id) {
    case "top": {
      // Busca o bastante para sobrar 60 novos depois de pular os grupos de cima (até 60 de cada um)
      const i = PERIODS.findIndex((x) => x.id === period);
      const p = PERIODS[i];
      const released = p.days == null ? "" : ` & first_release_date > ${now - p.days * 86400} & first_release_date <= ${now}`;
      const limit = Math.min(500, PER_GROUP * (i + 1));
      rows = await igdb<Raw[]>("games", `${FIELDS}; where ${where}${released} & total_rating_count >= ${p.minRatings}; sort total_rating desc; limit ${limit};`);
      break;
    }
    case "hot":
      rows = await byPopularity(platform, POPULARITY.visits);
      break;
    case "wanted":
      rows = await byPopularity(platform, POPULARITY.wantToPlay);
      break;
    case "new":
      rows = await igdb<Raw[]>(
        "games",
        `${FIELDS}; where ${where} & first_release_date > ${now - 90 * 86400} & first_release_date <= ${now}; sort total_rating_count desc; limit ${LIMIT};`,
      );
      break;
    case "soon":
      rows = await igdb<Raw[]>("games", `${FIELDS}; where ${where} & first_release_date > ${now}; sort hypes desc; limit ${LIMIT};`);
      break;
    default:
      // Listas guardadas (Metacritic, GameTrailers, IGN) têm o próprio caminho (getStoredGroups)
      rows = [];
  }
  return rows.map(toGame);
}

// Jogos do IGDB por id (listas guardadas no banco): uma consulta a cada 500, na ordem pedida
async function fetchByIds(key: string): Promise<DiscoverGame[]> {
  const ids = key.split(",").map(Number).filter(Boolean);
  const out: Raw[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    out.push(...(await igdb<Raw[]>("games", `${FIELDS}; where id = (${ids.slice(i, i + 500).join(",")}); limit 500;`)));
  }
  return out.map(toGame);
}
const getByIds = unstable_cache(fetchByIds, ["discover-ids-v5"], { revalidate: 60 * 60 * 12 });

/** As listas guardadas (Metacritic, GameTrailers ou IGN) da plataforma, sem os jogos, na ordem de exibição */
export async function listStoredLists(source: string, platform: PlatformId) {
  return db
    .select({ id: metacriticLists.id, group: metacriticLists.group, label: metacriticLists.label, position: metacriticLists.position, url: metacriticLists.url })
    .from(metacriticLists)
    .where(and(eq(metacriticLists.source, source), eq(metacriticLists.platform, platform)))
    .orderBy(asc(metacriticLists.position));
}
export type StoredListMeta = Awaited<ReturnType<typeof listStoredLists>>[number];

/** Uma lista guardada: a ordem e a nota (ou as visualizações) vêm do banco; capa, screenshots etc. do IGDB pelos ids */
export async function getStoredGroups(listId: string): Promise<DiscoverGroup[]> {
  const [row] = await db.select().from(metacriticLists).where(eq(metacriticLists.id, listId));
  if (!row) return [];
  const entries = row.entries.filter((e) => e.igdbId != null);
  const ids = [...new Set(entries.map((e) => e.igdbId!))];
  const byId = new Map((await getByIds(ids.join(","))).map((g) => [g.igdbId, g]));
  const seen = new Set<number>();
  const games: DiscoverGame[] = [];
  for (const e of entries) {
    const g = byId.get(e.igdbId!);
    if (!g || seen.has(g.igdbId)) continue;
    seen.add(g.igdbId);
    games.push(row.source === "mc" ? { ...g, score: e.score || undefined } : { ...g, views: Number(e.score) || undefined });
  }
  return [{ id: row.id, title: null, hint: null, games }];
}

// Atualiza a cada 12h: as listas mudam devagar e o IGDB limita a 4 req/s
export const getDiscoverList = unstable_cache(fetchList, ["discover-v9"], { revalidate: 60 * 60 * 12 });

// Tier list de incrementais: primeiro uma consulta só por nome igual ou que começa igual (30 nomes por vez); o que não
// achar vai para a busca normal do IGDB, um por um (a mesma do "Adicionar"). Fica com o resultado de nome igual, senão o que
// começa igual, senão o que contém; empate: o que sai no PC, depois o mais recente (a tier list é de jogos novos, e nomes
// como "Rock Bottom" têm vários jogos antigos)
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
function pick(entry: IncrementalEntry, rows: Raw[]): Raw | null {
  const names = [...new Set([norm(entry.title), norm(entry.q ?? entry.title)])];
  const score = (r: Raw) => {
    const n = norm(r.name);
    if (names.includes(n)) return 3;
    if (names.some((w) => n.startsWith(w))) return 2;
    if (names.some((w) => n.includes(w))) return 1;
    return 0;
  };
  const best = rows
    .map((r) => ({ r, s: score(r) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || Number(!!b.r.platforms?.includes(6)) - Number(!!a.r.platforms?.includes(6)) || (b.r.first_release_date ?? Infinity) - (a.r.first_release_date ?? Infinity));
  return best[0]?.r ?? null;
}

type Resolved = { title: string; game: DiscoverGame | null; platforms: number[] };
const quote = (s: string) => `"${s.replace(/["\\]/g, "")}"`;

// Recebe a lista em JSON: ela é a chave do cache, então mexer na tier list no código não espera o cache vencer
async function fetchIncremental(json: string): Promise<Resolved[]> {
  const entries = (JSON.parse(json) as IncrementalEntry[][]).flat();
  const raws = new Map<number, Raw>();
  // Com id fixo: uma consulta só
  const fixed = entries.map((e, i) => ({ e, i })).filter((x) => x.e.igdb);
  if (fixed.length) {
    const rows = await igdb<Raw[]>("games", `${FIELDS}; where id = (${fixed.map((x) => x.e.igdb).join(",")}); limit 500;`);
    for (const { e, i } of fixed) {
      const r = rows.find((x) => x.id === e.igdb);
      if (r) raws.set(i, r);
    }
  }
  // Nome igual ou que começa igual (sem diferenciar maiúsculas)
  const byName = entries.map((e, i) => ({ e, i })).filter((x) => !x.e.igdb);
  for (let k = 0; k < byName.length; k += 30) {
    const chunk = byName.slice(k, k + 30);
    const names = [...new Set(chunk.flatMap(({ e }) => [e.title, e.q ?? e.title]))];
    const rows = await igdb<Raw[]>("games", `${FIELDS}; where (${names.map((n) => `name ~ ${quote(n)}*`).join(" | ")}) & game_type = ${GAME_TYPES}; limit 500;`);
    for (const { e, i } of chunk) {
      const r = pick(e, rows);
      if (r) raws.set(i, r);
    }
  }
  // O resto: busca do IGDB, que acha nome escrito diferente ("IncreKnight" e "Incre Knight")
  for (const { e, i } of byName.filter((x) => !raws.has(x.i))) {
    const rows = await igdb<Raw[]>("games", `search ${quote(e.q ?? e.title)}; ${FIELDS}; where game_type = ${GAME_TYPES}; limit 15;`);
    const r = pick(e, rows);
    if (r) raws.set(i, r);
  }
  // Nada achado é falha do IGDB, não da lista: erro não fica no cache
  if (!raws.size) throw new Error("IGDB não achou nenhum jogo da lista de incrementais");
  return entries.map((e, i) => {
    const raw = raws.get(i);
    return { title: e.title, game: raw ? toGame(raw) : null, platforms: raw?.platforms ?? [] };
  });
}
const getIncremental = unstable_cache(fetchIncremental, ["discover-incremental-v2"], { revalidate: 60 * 60 * 24 * 7 });

/** Um grupo por tier, só com os jogos da plataforma; no PC, o pé de cada grupo lista o que o IGDB não achou */
async function getIncrementalGroups(platformId: PlatformId): Promise<DiscoverGroup[]> {
  const resolved = await getIncremental(JSON.stringify(INCREMENTAL_TIERS.map((t) => t.games))).catch((e) => {
    console.error(e);
    return INCREMENTAL_TIERS.flatMap((t) => t.games.map((g): Resolved => ({ title: g.title, game: null, platforms: [] })));
  });
  const platform = platformOf(platformId).igdb;
  let i = 0;
  return INCREMENTAL_TIERS.map((tier) => {
    // Repetido só dentro da seção: as recomendações do Gemini repetem jogos dos tiers de propósito
    const seen = new Set<number>();
    const games: DiscoverGame[] = [];
    const missing: string[] = [];
    for (const { title, game, platforms } of resolved.slice(i, (i += tier.games.length))) {
      if (!game) missing.push(title);
      else if (!seen.has(game.igdbId) && platforms.includes(platform)) {
        seen.add(game.igdbId);
        games.push(game);
      }
    }
    return { id: tier.id, title: tier.title, hint: tier.hint, games, missing: platformId === "pc" ? missing : undefined };
  });
}

// Lista pronta para a página: "Melhores" vem em grupos por data de lançamento, cada um sem repetir os de cima
export async function getDiscoverGroups(platform: PlatformId, id: ListId): Promise<DiscoverGroup[]> {
  if (id === "incremental") return getIncrementalGroups(platform);
  if (id !== "top") return [{ id, title: null, hint: null, games: await getDiscoverList(platform, id) }];
  const lists = await Promise.all(PERIODS.map((p) => getDiscoverList(platform, "top", p.id)));
  const seen = new Set<number>();
  return PERIODS.map((p, i) => {
    const games = lists[i].filter((g) => !seen.has(g.igdbId)).slice(0, PER_GROUP);
    for (const g of games) seen.add(g.igdbId);
    return { id: p.id, title: p.label, hint: p.hint, games };
  }).filter((g) => g.games.length);
}
