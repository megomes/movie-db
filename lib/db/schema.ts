import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  bigint,
  boolean,
  date,
  real,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const kindEnum = pgEnum("item_kind", ["movie", "series", "game", "book"]);
export const matchStatusEnum = pgEnum("match_status", ["matched", "needs_review", "unmatched"]);

export type Kind = (typeof kindEnum.enumValues)[number];

export type Provider = { id: number; name: string; logo: string | null };

export type Availability = {
  link?: string | null;
  flatrate?: Provider[];
  free?: Provider[];
  ads?: Provider[];
  rent?: Provider[];
  buy?: Provider[];
};

export type Ratings = {
  imdb?: number | null;
  imdbVotes?: number | null;
  rottenTomatoes?: number | null;
  metacritic?: number | null;
  tmdb?: number | null;
  igdb?: number | null;
  igdbCount?: number | null;
  igdbCritic?: number | null;
  igdbCriticCount?: number | null;
  hardcover?: number | null;
  hardcoverCount?: number | null;
};

export type SteamPrice = {
  appId: string;
  final: number | null;
  initial: number | null;
  discountPercent: number;
  formatted: string | null;
  isFree: boolean;
};

export type CastMember = { name: string; role: string | null; photo: string | null };

export type Candidate = {
  externalId: string;
  title: string;
  year: number | null;
  cover: string | null;
  subtitle: string | null;
};

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: kindEnum("kind").notNull(),
    title: text("title").notNull(),
    originalTitle: text("original_title"),
    year: integer("year"),
    // Lançamento (YYYY-MM-DD; para datas aproximadas, o fim do período) e rótulo para a capa ("23 fev 2027", "2027", "Sem data")
    releaseDate: date("release_date", { mode: "string" }),
    releaseLabel: text("release_label"),
    // Ainda não lançado (ou lançou e a pessoa ainda não abriu): a capa mostra a data ou "Lançou!"
    awaitingRelease: boolean("awaiting_release").notNull().default(false),
    coverUrl: text("cover_url"),
    backdropUrl: text("backdrop_url"),
    // Cor dominante da capa (#rrggbb) e miniatura borrada (data URL) para placeholder instantâneo
    coverColor: text("cover_color"),
    coverBlur: text("cover_blur"),
    // Screenshots/artes (jogos) e imagens de cena (filmes/séries), URLs canônicas
    gallery: text("gallery").array().notNull().default([]),
    // ID do vídeo no YouTube
    trailer: text("trailer"),
    // Logotipo do título (PNG transparente) para usar no lugar do texto no destaque
    logoUrl: text("logo_url"),
    overview: text("overview"),
    genres: text("genres").array().notNull().default([]),
    creators: text("creators").array().notNull().default([]),
    cast: jsonb("cast").$type<CastMember[]>().notNull().default([]),

    // Tempo pra consumir, normalizado em minutos (filme: duração; série: total estimado; jogo: tempo pra zerar; livro: páginas * 1.5)
    minutes: integer("minutes"),
    runtimeMinutes: integer("runtime_minutes"),
    seasons: integer("seasons"),
    episodes: integer("episodes"),
    pages: integer("pages"),

    // Jogos
    platforms: text("platforms").array().notNull().default([]),
    myPlatforms: text("my_platforms").array().notNull().default([]),
    // Plataformas ("PC", "Switch") em que a pessoa não quer ver o jogo, mesmo que ele saia nelas
    hiddenPlatforms: text("hidden_platforms").array().notNull().default([]),
    gamePass: boolean("game_pass").notNull().default(false),
    steamPrice: jsonb("steam_price").$type<SteamPrice | null>(),
    // FitGirl Repacks: link do repack se existir na base; fitgirlCheckedAt confirma que já foi conferido (mesmo quando não existe)
    fitgirlUrl: text("fitgirl_url"),
    fitgirlTitle: text("fitgirl_title"),
    fitgirlPublishedAt: timestamp("fitgirl_published_at", { withTimezone: true }),
    fitgirlCheckedAt: timestamp("fitgirl_checked_at", { withTimezone: true }),
    // Acabou de sair na FitGirl: destaca na capa/lista até a pessoa abrir o item
    fitgirlNew: boolean("fitgirl_new").notNull().default(false),

    // Livros
    category: text("category"),

    // IDs externos
    tmdbId: integer("tmdb_id"),
    imdbId: text("imdb_id"),
    igdbId: integer("igdb_id"),
    steamAppId: text("steam_app_id"),
    googleBooksId: text("google_books_id"),
    hardcoverSlug: text("hardcover_slug"),
    isbn: text("isbn"),

    ratings: jsonb("ratings").$type<Ratings>().notNull().default({}),
    // Nota normalizada 0-10 para ordenação
    score: real("score"),
    availability: jsonb("availability").$type<Availability>().notNull().default({}),

    summary: text("summary"),
    notes: text("notes"),
    priority: integer("priority"),
    // "Quero muito": sobe na lista e pesa mais no sorteio
    pinned: boolean("pinned").notNull().default(false),
    // Tags do dono (tabela tags), ex.: categoria do livro, console do jogo
    tagIds: uuid("tag_ids").array().notNull().default([]),

    matchStatus: matchStatusEnum("match_status").notNull().default("matched"),
    candidates: jsonb("candidates").$type<Candidate[]>().notNull().default([]),
    searchQuery: text("search_query"),

    source: text("source").notNull().default("manual"),
    sourcePath: text("source_path"),
    // Dono do backlog (cada pessoa tem o seu)
    ownerId: text("owner_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    enrichedAt: timestamp("enriched_at", { withTimezone: true }),
    doneAt: timestamp("done_at", { withTimezone: true }),
  },
  (t) => [
    index("items_owner_idx").on(t.ownerId),
    index("items_kind_idx").on(t.kind),
    index("items_match_idx").on(t.matchStatus),
    index("items_done_idx").on(t.doneAt),
  ],
);

// Tags pessoais por divisão (cada pessoa gerencia as suas)
export const tags = pgTable(
  "tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    kind: kindEnum("kind").notNull(),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("tags_owner_kind_name").on(t.ownerId, t.kind, t.name)],
);

export type Tag = typeof tags.$inferSelect;

// Jogos instalados de cada pessoa, no Switch ou no PC (com o tamanho, que as APIs não dão)
export const switchGames = pgTable(
  "switch_games",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    // "switch" ou "pc"
    platform: text("platform").notNull().default("switch"),
    title: text("title").notNull(),
    sizeMb: integer("size_mb").notNull(),
    igdbId: integer("igdb_id"),
    coverUrl: text("cover_url"),
    // Screenshots do IGDB (passeia por elas com o mouse na capa)
    screenshots: text("screenshots").array().notNull().default([]),
    // Preenchido quando quem registrou foi o app do Windows ("steam:123", "xbox:Pkg", "pasta:C:\\Games\\X").
    // O app é a fonte da verdade desses: o que sumiu do PC sai daqui; os registrados à mão ficam.
    launcherKey: text("launcher_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("switch_games_owner_platform_title").on(t.ownerId, t.platform, t.title)],
);

export type SwitchGame = typeof switchGames.$inferSelect;

// Listas do Metacritic guardadas (scripts/metacritic-sync.ts): só posição, nome, nota e o jogo do IGDB correspondente.
// O Descobrir lê daqui e busca capa/screenshots no IGDB pelos ids, sem ir ao Metacritic na hora.
// score: nota (Metacritic) ou visualizações somadas dos trailers (GameTrailers, IGN)
export type MetacriticEntry = { rank: number; title: string; year: number | null; score: string; igdbId: number | null };
export const metacriticLists = pgTable("metacritic_lists", {
  // Ex.: "pc/top", "switch/ano-2025", "pc/genero-roguelike" (Metacritic); "ign/pc/top" (trailers)
  id: text("id").primaryKey(),
  // De onde vem a lista: "mc" (Metacritic), "gametrailers" ou "ign" (trailers mais vistos no YouTube)
  source: text("source").notNull().default("mc"),
  // "pc", "switch" ou "android" (as plataformas do Descobrir)
  platform: text("platform").notNull(),
  // "geral", "ano" ou "genero"
  group: text("group").notNull(),
  label: text("label").notNull(),
  position: integer("position").notNull().default(0),
  // Página de origem no Metacritic
  url: text("url").notNull(),
  entries: jsonb("entries").$type<MetacriticEntry[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Curtidas de vídeos do YouTube já conferidas pelo sync de trailers: muita visualização com pouquíssima curtida é anúncio
// pago (impulsionado), que não conta. Guardado para não perguntar de novo a cada rodada.
export const youtubeLikes = pgTable("youtube_likes", {
  videoId: text("video_id").primaryKey(),
  views: bigint("views", { mode: "number" }).notNull(),
  likes: integer("likes"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

// Jogos, filmes e séries sugeridos por outras IAs (a partir do backlog exportado), com quais IAs sugeriram cada um
export const aiSuggestions = pgTable(
  "ai_suggestions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    kind: kindEnum("kind").notNull().default("game"),
    // Jogo: IGDB; filme/série: TMDB
    igdbId: integer("igdb_id"),
    tmdbId: integer("tmdb_id"),
    title: text("title").notNull(),
    year: integer("year"),
    coverUrl: text("cover_url"),
    screenshots: text("screenshots").array().notNull().default([]),
    genres: text("genres").array().notNull().default([]),
    rating: integer("rating"),
    // Ex.: ["Claude", "ChatGPT", "Grok"]
    sources: text("sources").array().notNull().default([]),
    // Categoria normalizada (lib/ai-picks.ts): a que mais IAs usaram para esse jogo
    category: text("category"),
    // Por que cada IA sugeriu, em poucas palavras: { Claude: "...", Grok: "..." }
    reasons: jsonb("reasons").$type<Record<string, string>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ai_suggestions_owner_igdb").on(t.ownerId, t.igdbId),
    uniqueIndex("ai_suggestions_owner_tmdb").on(t.ownerId, t.kind, t.tmdbId),
  ],
);

export const profiles = pgTable("profiles", {
  userId: text("user_id").primaryKey(),
  email: text("email").notNull(),
  name: text("name"),
  image: text("image"),
  providerIds: integer("provider_ids").array().notNull().default([]),
  // SteamID64 (o app do Windows descobre sozinho) para importar a lista de desejos pública
  steamId: text("steam_id"),
  steamWishlistAt: timestamp("steam_wishlist_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Tokens do app do Windows (Backlog Launcher). Guarda só o hash; o token vai uma vez para o app.
export const launcherTokens = pgTable("launcher_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
});

export const pushSubscriptions = pgTable("push_subscriptions", {
  endpoint: text("endpoint").primaryKey(),
  userId: text("user_id").notNull(),
  keys: jsonb("keys").$type<{ p256dh: string; auth: string }>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Catálogo do FitGirl Repacks (de/para local mantido pelo scripts/fitgirl-sync.ts e pelo cron diário).
// Guarda cada repack publicado na base do site para confirmar rapidamente se um jogo está lá ou não.
export const fitgirlRepacks = pgTable(
  "fitgirl_repacks",
  {
    postId: integer("post_id").primaryKey(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    cleanTitle: text("clean_title").notNull(),
    normalizedTitle: text("normalized_title").notNull(),
    url: text("url").notNull(),
    categories: integer("categories").array().notNull().default([]),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    modifiedAt: timestamp("modified_at", { withTimezone: true }).notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("fitgirl_repacks_norm_idx").on(t.normalizedTitle),
    index("fitgirl_repacks_pub_idx").on(t.publishedAt),
  ],
);

export type FitgirlRepack = typeof fitgirlRepacks.$inferSelect;
export type Item = typeof items.$inferSelect;
export type NewItem = typeof items.$inferInsert;
