import { desc, eq, inArray, isNull, and, sql } from "drizzle-orm";
import { db, fitgirlRepacks, items, type FitgirlRepack, type Item } from "@/lib/db";
import { normalize, similarity, sleep } from "./http";

const API_BASE = "https://fitgirl-repacks.site/wp-json/wp/v2/posts";

// Categorias de jogos/repacks no WordPress da FitGirl:
// 5 = Lossless Repack, 319 = Hypervisor Bypass, 43 = Switch Emulated, 330 = Switch 2 Emulated, 42 = PS3 Emulated.
// Ignora Uncategorized (Upcoming Repacks), Updates Digest, Russian Movies e Amelie R&D.
export const REPACK_CATEGORIES = [5, 319, 43, 330, 42] as const;
const PC_NATIVE_CATEGORIES = new Set([5, 319]);

type WpPost = {
  id: number;
  date: string;
  date_gmt?: string;
  modified: string;
  modified_gmt?: string;
  slug: string;
  link: string;
  title: { rendered: string };
  categories: number[];
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
  hellip: "...",
  trade: "",
  reg: "",
  copy: "",
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (m, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? m);
}

const EDITION_WORDS =
  "(?:digital\\s+)?(?:deluxe|ultimate|complete|definitive|collector'?s|director'?s\\s+cut|game\\s+of\\s+the\\s+year|goty|gold|special|standard|anniversary|enhanced|premium|expanded|supporter|founder'?s|launch|day\\s+one|master|royal|imperial|legendary|limited|extended|phantom\\s+liberty|shadow\\s+of\\s+the\\s+erdtree)";

const META_AFTER_DASH = new RegExp(
  `^(?:v?\\d+\\.\\d+|build\\b|update\\b|hotfix\\b|early\\s+access\\b|all\\s+dlcs?\\b|\\d+\\s+dlcs?\\b|dlcs?\\b|bonus\\b|repack\\b|multiplayer\\b|co-?op\\b|recompiled\\b|emulated\\b|fitgirl\\b|demo\\b|beta\\b|alpha\\b|episode\\b|season\\b|soundtrack\\b|ost\\b|${EDITION_WORDS}\\b)`,
  "i",
);

const EDITION_SUFFIX_RE = new RegExp(
  `(?:\\s*[:–—-]\\s*|\\s+)(?:${EDITION_WORDS})(?:\\s+(?:edition|cut|version|pack|bundle|collection))?$`,
  "i",
);

/**
 * Extrai o nome limpo do jogo a partir do título do post da FitGirl.
 * Ex.: "Hollow Knight: Silksong & Soundtrack Bundle, v1.1.33339 + Bonus OST" -> "Hollow Knight: Silksong"
 */
export function cleanFitgirlTitle(raw: string): string {
  let s = decodeHtmlEntities(raw).replace(/\s+/g, " ").trim();

  // Remove "+ 4 DLCs", "+ Bonus OST", "+ All DLCs", etc.
  s = s.replace(/\s+\+\s+.+$/, "");

  // Remove blocos após " – ", " — ", " - " ou " | " quando começam com versão, build, edição ou metadado de repack
  const dashRe = /\s+[–—-]\s+|\s+\|\s+/g;
  let match: RegExpExecArray | null;
  while ((match = dashRe.exec(s)) !== null) {
    const after = s.slice(match.index + match[0].length).trim();
    if (META_AFTER_DASH.test(after)) {
      s = s.slice(0, match.index).trim();
      break;
    }
  }

  // Remove ", v1.2...", ", Build 123...", ", Digital Deluxe..."
  s = s.replace(/,\s*(?:v\d|build\b|update\b|hotfix\b|early\s+access\b|digital\b|deluxe\b|ultimate\b|complete\b|definitive\b|goty\b|repack\b|bonus\b|all\s+dlcs?\b|\d+\s+dlcs?\b).*$/i, "");

  // Remove "& Soundtrack Bundle", "& Bonus..."
  s = s.replace(/\s+&\s+(?:soundtrack|ost|bonus|all\s+dlcs?|\d+\s+dlcs?|artbook).*$/i, "");

  // Remove parênteses ou colchetes finais com versão/repack/plataforma/ano
  s = s.replace(/\s*[\(\[](?:[^)\]]*(?:v\d|build|repack|emulat|recompiled|switch|ps3|pc|early access|dlc|bonus|multiplayer|fitgirl|^\d{4}$))[^)\]]*[\)\]]\s*$/gi, "");

  return s.replace(/[\s,–—-]+$/, "").trim();
}

/** Remove sufixos de edição ("Deluxe Edition", "Complete Edition", etc.) para ampliar o casamento sem gerar falsos positivos. */
export function stripEditionSuffix(title: string): string {
  let s = title.trim();
  for (let i = 0; i < 2; i++) {
    const next = s.replace(EDITION_SUFFIX_RE, "").trim();
    if (next === s || next.length < 3) break;
    s = next;
  }
  return s;
}

const numbersKey = (normalized: string) => (normalized.match(/\d+/g) ?? []).join(",");

function parseWpDate(gmt: string | undefined, local: string): Date {
  if (gmt) return new Date(gmt.endsWith("Z") ? gmt : `${gmt}Z`);
  return new Date(local.endsWith("Z") ? local : `${local}Z`);
}

function repackPriority(a: FitgirlRepack, b: FitgirlRepack): number {
  const pcA = a.categories.some((c) => PC_NATIVE_CATEGORIES.has(c)) ? 1 : 0;
  const pcB = b.categories.some((c) => PC_NATIVE_CATEGORIES.has(c)) ? 1 : 0;
  if (pcA !== pcB) return pcB - pcA;
  return b.publishedAt.getTime() - a.publishedAt.getTime();
}

export type FitgirlIndex = {
  byNorm: Map<string, FitgirlRepack[]>;
  bySlug: Map<string, FitgirlRepack[]>;
  all: { repack: FitgirlRepack; norm: string; baseNorm: string; nums: string }[];
};

export function buildFitgirlIndex(repacks: FitgirlRepack[]): FitgirlIndex {
  const byNorm = new Map<string, FitgirlRepack[]>();
  const bySlug = new Map<string, FitgirlRepack[]>();
  const all: FitgirlIndex["all"] = [];

  const push = (map: Map<string, FitgirlRepack[]>, key: string, r: FitgirlRepack) => {
    if (!key) return;
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  };

  for (const r of repacks) {
    const norm = r.normalizedTitle || normalize(r.cleanTitle);
    const baseNorm = normalize(stripEditionSuffix(r.cleanTitle));
    const slugNorm = normalize(r.slug.replace(/-/g, " "));
    push(byNorm, norm, r);
    if (baseNorm && baseNorm !== norm) push(byNorm, baseNorm, r);
    push(bySlug, slugNorm, r);
    all.push({ repack: r, norm, baseNorm, nums: numbersKey(norm) });
  }

  for (const list of byNorm.values()) list.sort(repackPriority);
  for (const list of bySlug.values()) list.sort(repackPriority);

  return { byNorm, bySlug, all };
}

/**
 * Encontra o repack correspondente na FitGirl para um jogo (título e título original).
 * Evita falsos positivos de sequências (ex.: "Hades" nunca casa com "Hades II").
 */
export function matchGameInFitgirlIndex(
  game: { title: string; originalTitle?: string | null },
  index: FitgirlIndex,
): FitgirlRepack | null {
  const rawNames = [game.title, game.originalTitle].filter((x): x is string => !!x?.trim());
  const keys = new Set<string>();
  for (const name of rawNames) {
    const n = normalize(name);
    if (n) keys.add(n);
    const base = normalize(stripEditionSuffix(name));
    if (base) keys.add(base);
  }

  // 1. Correspondência exata por título normalizado (ou sem sufixo de edição)
  for (const k of keys) {
    const hit = index.byNorm.get(k)?.[0];
    if (hit) return hit;
  }

  // 2. Correspondência exata pelo slug da URL
  for (const k of keys) {
    const hit = index.bySlug.get(k)?.[0];
    if (hit) return hit;
  }

  // 3. Similaridade alta (>= 0.90) para títulos com 2+ palavras e exatamente os mesmos números/sequências
  let best: { repack: FitgirlRepack; score: number } | null = null;
  for (const k of keys) {
    if (k.split(" ").length < 2) continue;
    const kNums = numbersKey(k);
    for (const entry of index.all) {
      if (entry.nums !== kNums) continue;
      const s = Math.max(similarity(k, entry.norm), entry.baseNorm !== entry.norm ? similarity(k, entry.baseNorm) : 0);
      if (s >= 0.9 && (!best || s > best.score || (s === best.score && repackPriority(entry.repack, best.repack) < 0))) {
        best = { repack: entry.repack, score: s };
      }
    }
  }
  return best?.repack ?? null;
}

/** Busca rápida no banco local (`fitgirl_repacks`) para um jogo individual (cadastro, página /jogo/[igdbId]). */
export async function findFitgirlMatchInDb(title: string, originalTitle?: string | null): Promise<FitgirlRepack | null> {
  const candidates = new Set<string>();
  for (const raw of [title, originalTitle].filter((x): x is string => !!x?.trim())) {
    const n = normalize(raw);
    if (n) candidates.add(n);
    const b = normalize(stripEditionSuffix(raw));
    if (b) candidates.add(b);
  }
  if (!candidates.size) return null;

  const exact = await db
    .select()
    .from(fitgirlRepacks)
    .where(inArray(fitgirlRepacks.normalizedTitle, [...candidates]));
  if (exact.length) {
    exact.sort(repackPriority);
    return exact[0];
  }

  // Tenta também pelo slug gerado a partir do título
  const slugs = [...candidates].map((c) => c.replace(/\s+/g, "-"));
  const bySlug = await db
    .select()
    .from(fitgirlRepacks)
    .where(inArray(fitgirlRepacks.slug, slugs));
  if (bySlug.length) {
    bySlug.sort(repackPriority);
    return bySlug[0];
  }

  return null;
}

/** Verifica se a tabela `fitgirl_repacks` já foi populada ao menos uma vez. */
export async function hasFitgirlCatalog(): Promise<boolean> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(fitgirlRepacks);
  return (row?.n ?? 0) > 0;
}

async function fetchWpPage(params: URLSearchParams, retries = 3): Promise<{ posts: WpPost[]; totalPages: number; total: number }> {
  const url = `${API_BASE}?${params.toString()}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "movie-db-backlog/1.0 (+https://fitgirl-repacks.site)",
        Accept: "application/json",
      },
    });
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 2000 * 2 ** attempt;
      await sleep(wait);
      continue;
    }
    if (res.status === 400) {
      // WordPress devolve 400 rest_post_invalid_page_number quando passa da última página
      return { posts: [], totalPages: 0, total: 0 };
    }
    if (!res.ok) {
      throw new Error(`FitGirl API ${res.status} ${res.statusText}`);
    }
    const posts = (await res.json()) as WpPost[];
    const totalPages = Number(res.headers.get("x-wp-totalpages") ?? "1") || 1;
    const total = Number(res.headers.get("x-wp-total") ?? String(posts.length)) || posts.length;
    return { posts, totalPages, total };
  }
}

async function upsertRepacks(posts: WpPost[]) {
  if (!posts.length) return 0;
  const now = new Date();
  const rows = posts.map((p) => {
    const title = decodeHtmlEntities(p.title.rendered).replace(/\s+/g, " ").trim();
    const cleanTitle = cleanFitgirlTitle(title);
    const normalizedTitle = normalize(cleanTitle);
    return {
      postId: p.id,
      slug: p.slug,
      title,
      cleanTitle,
      normalizedTitle,
      url: p.link,
      categories: p.categories ?? [],
      publishedAt: parseWpDate(p.date_gmt, p.date),
      modifiedAt: parseWpDate(p.modified_gmt, p.modified),
      syncedAt: now,
    };
  });

  await db
    .insert(fitgirlRepacks)
    .values(rows)
    .onConflictDoUpdate({
      target: fitgirlRepacks.postId,
      set: {
        slug: sql`excluded.slug`,
        title: sql`excluded.title`,
        cleanTitle: sql`excluded.clean_title`,
        normalizedTitle: sql`excluded.normalized_title`,
        url: sql`excluded.url`,
        categories: sql`excluded.categories`,
        publishedAt: sql`excluded.published_at`,
        modifiedAt: sql`excluded.modified_at`,
        syncedAt: sql`excluded.synced_at`,
      },
    });
  return rows.length;
}

/**
 * Sincroniza o catálogo do FitGirl Repacks para a tabela local `fitgirl_repacks`.
 * - `full: true`: baixa todas as páginas (carga inicial, ~75 páginas).
 * - `full: false`: incremental desde o último `modified_at` salvo (1-2 páginas por dia no cron).
 */
export async function syncFitgirlCatalog(opts: {
  full?: boolean;
  maxPages?: number;
  delayMs?: number;
  dry?: boolean;
  onProgress?: (info: { page: number; totalPages: number; fetched: number }) => void;
} = {}): Promise<{ mode: "full" | "incremental"; pages: number; synced: number }> {
  const { maxPages, delayMs = 350, dry = false, onProgress } = opts;

  let modifiedAfter: string | null = null;
  if (!opts.full) {
    const [latest] = await db
      .select({ modifiedAt: fitgirlRepacks.modifiedAt })
      .from(fitgirlRepacks)
      .orderBy(desc(fitgirlRepacks.modifiedAt))
      .limit(1);
    if (latest?.modifiedAt) {
      // Margem de 2 horas para não perder nenhum post editado/publicado no limite da janela
      modifiedAfter = new Date(latest.modifiedAt.getTime() - 2 * 3_600_000).toISOString();
    }
  }

  const mode: "full" | "incremental" = modifiedAfter ? "incremental" : "full";
  let synced = 0;
  let pages = 0;

  for (let page = 1; ; page++) {
    if (maxPages && page > maxPages) break;
    const params = new URLSearchParams({
      per_page: "100",
      page: String(page),
      categories: REPACK_CATEGORIES.join(","),
      _fields: "id,date,date_gmt,modified,modified_gmt,slug,link,title,categories",
      orderby: modifiedAfter ? "modified" : "date",
      order: "desc",
    });
    if (modifiedAfter) params.set("modified_after", modifiedAfter);

    const { posts, totalPages } = await fetchWpPage(params);
    if (!posts.length) break;

    if (!dry) await upsertRepacks(posts);
    synced += posts.length;
    pages = page;
    onProgress?.({ page, totalPages, fetched: synced });

    if (page >= totalPages) break;
    if (delayMs > 0) await sleep(delayMs);
  }

  return { mode, pages, synced };
}

export type ReconcileResult = {
  checked: number;
  matched: number;
  newlyAvailable: { item: Item; repack: FitgirlRepack }[];
};

/**
 * Faz o de/para entre todos os jogos ativos em `items` e a base local `fitgirl_repacks`.
 * Atualiza `fitgirlUrl`, `fitgirlTitle`, `fitgirlPublishedAt` e `fitgirlCheckedAt`.
 * Quando `markNew` é true, destaca (`fitgirlNew = true`) jogos que antes não estavam na FitGirl e agora saíram lá.
 */
export async function reconcileItemsWithFitgirl(opts: { markNew?: boolean; dry?: boolean } = {}): Promise<ReconcileResult> {
  const { markNew = false, dry = false } = opts;

  const [repacks, games] = await Promise.all([
    db.select().from(fitgirlRepacks),
    db.select().from(items).where(and(eq(items.kind, "game"), isNull(items.doneAt))),
  ]);

  if (!repacks.length) {
    return { checked: 0, matched: 0, newlyAvailable: [] };
  }

  const index = buildFitgirlIndex(repacks);
  const now = new Date();
  let matched = 0;
  const newlyAvailable: ReconcileResult["newlyAvailable"] = [];

  for (const game of games) {
    const hit = matchGameInFitgirlIndex(game, index);
    if (hit) matched++;

    const wasCheckedAndMissing = game.fitgirlCheckedAt != null && !game.fitgirlUrl;
    const justReleasedOnFitgirl = !!hit && markNew && wasCheckedAndMissing;

    if (justReleasedOnFitgirl && hit) {
      newlyAvailable.push({ item: game, repack: hit });
    }

    const changed =
      (hit?.url ?? null) !== game.fitgirlUrl ||
      (hit?.title ?? null) !== game.fitgirlTitle ||
      (hit?.publishedAt.getTime() ?? null) !== (game.fitgirlPublishedAt?.getTime() ?? null) ||
      justReleasedOnFitgirl ||
      !game.fitgirlCheckedAt;

    if (!dry && changed) {
      await db
        .update(items)
        .set({
          fitgirlUrl: hit?.url ?? null,
          fitgirlTitle: hit?.title ?? null,
          fitgirlPublishedAt: hit?.publishedAt ?? null,
          fitgirlCheckedAt: now,
          ...(justReleasedOnFitgirl ? { fitgirlNew: true } : !hit && game.fitgirlNew ? { fitgirlNew: false } : {}),
        })
        .where(eq(items.id, game.id));
    }
  }

  return { checked: games.length, matched, newlyAvailable };
}
