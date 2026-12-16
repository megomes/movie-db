// Lista "Incremental" do Descobrir: a tier list de u/ErykDante no r/incremental_games (na ordem da imagem, da esquerda
// para a direita) e, no fim, parecidos que não estão nela e as recomendações do Gemini. Os jogos são achados no IGDB pelo nome; `q` troca o
// texto da busca e `igdb` fixa o id quando o nome acha o jogo errado. O que o IGDB não tiver aparece no pé da seção.

export type IncrementalEntry = { title: string; q?: string; igdb?: number };
export type IncrementalTier = { id: string; title: string; hint: string | null; games: IncrementalEntry[] };

const t = (...titles: (string | IncrementalEntry)[]): IncrementalEntry[] => titles.map((x) => (typeof x === "string" ? { title: x } : x));

export const INCREMENTAL_SOURCE = { label: "u/ErykDante no r/incremental_games", url: "https://www.reddit.com/r/incremental_games/" };

export const INCREMENTAL_TIERS: IncrementalTier[] = [
  {
    id: "s",
    title: "Tier S",
    hint: null,
    games: t("Shelldiver", "Chef Knight", "Sludgineers", "Bills Must Be Paid", "IncreKnight", "Click the Button", "Wildgrowth", "Berry Bury Berry", "Rock Bottom", "Feed the AI", "Crack the Pack"),
  },
  {
    id: "a",
    title: "Tier A",
    hint: null,
    games: t(
      "Nebulock",
      "Outhold",
      "Fortune Mill",
      "Astrodle",
      "Smashing Bottles",
      "Astro Prospector",
      "Dice People",
      "Meeple Incremental",
      { title: "Master Healer Kale", q: "Master Healer Kale with useless party" },
      "Legion Breaker",
      "Nodebuster",
      "Digseum",
      "Cookie Clicker",
      "HexCore",
      "Loot Frog",
      "Minutescape",
      "Keep on Mining! Worlds",
      "Loot Loop",
      "Max Manos",
      "A Game About Feeding a Black Hole",
      { title: "MeowSquad: Incremental Fishing", q: "MeowSquad" },
      "Space Rock Breaker",
      "Trainatic",
      "Sir, We Have an Orc Problem",
      "Growing My Manhole",
      "The Eternal Woods",
      "Piñata Go Boom",
      { title: "Leaf Blower Revolution", q: "Leaf Blower Revolution - Idle Game" },
      "Scritchy Scratchy",
    ),
  },
  {
    id: "b",
    title: "Tier B",
    hint: null,
    games: t("Click and Conquer", "Holding Pattern", "Deep Space Cache", "Peg Champ", "Magic Archery", "Budgie's Bug Shop", "IncreDicer", "Pegfinity", "The Gnorp Apologue", "Snakecremental", "Tower Wizard"),
  },
  {
    id: "c",
    title: "Tier C",
    hint: null,
    games: t("Lumberjacked", "Rogue Snake", "To the Core", "Maktala", "Aerolicious"),
  },
  {
    id: "d",
    title: "Tier D",
    hint: null,
    games: t("Lyca", "Kiwi Clicker", "Ultratap", "Rock Island", "You Know the Drill", "Zero Stress King: Idle Defense", "Kick Back Clicker", "Feed the Reactor", "One Million Coins"),
  },
  {
    id: "extra",
    title: "Parecidos fora da tier list",
    hint: "Clássicos, idles de deixar aberto e roguelites com progressão incremental. Todos pagos uma vez, sem loja nem anúncio",
    games: t(
      // Clássicos
      "Universal Paperclips",
      "Melvor Idle",
      "A Dark Room",
      "Increlution",
      "Spaceplan",
      "Orb of Creation",
      "Shapez 2",
      "Upload Labs",
      // Idle de deixar aberto
      "Rusty's Retirement",
      "Plantera",
      "Tiny Pasture",
      // Roguelite com camada incremental
      "Ball x Pit",
      "Vampire Survivors",
      "Brotato",
      "Halls of Torment",
      "Luck be a Landlord",
      "Loop Hero",
      "Peglin",
      "Dome Keeper",
      "Everything Is Crab",
      "A Game About Digging a Hole",
    ),
  },
  {
    id: "gemini",
    title: "Recomendações do Gemini",
    hint: "Micro-incrementais ativos como Shred a Billion e Quadrillion Carrots: feedback imediato, upgrade novo a cada poucos segundos e fim em poucas horas",
    games: t("Nodebuster", "The Gnorp Apologue", "Digseum", "To the Core", "Magic Archery", "Nubby's Number Factory"),
  },
];
