// Lançamento: data (quando exata ou aproximada), rótulo em português para a capa e se ainda está por vir.

export type Release = { releaseDate: string | null; releaseLabel: string | null; upcoming: boolean };

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const today = () => new Date().toISOString().slice(0, 10);

/** "2027-02-23" -> "23 fev 2027" */
export function dayLabel(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

// IGDB date_format: 0 dia, 1 mês, 2 ano, 3-6 trimestre, 7 sem data
type IgdbDate = { date?: number; human?: string; date_format?: number | { id: number } };

export function igdbRelease(first?: number, dates: IgdbDate[] = []): Release {
  const fmt = (d: IgdbDate) => (typeof d.date_format === "object" ? d.date_format.id : d.date_format) ?? 0;
  if (!first) {
    // Sem data nenhuma: só conta como "em breve" se o IGDB diz explicitamente que é sem data (TBD)
    const tbd = dates.some((d) => fmt(d) === 7 || d.human === "TBD");
    return { releaseDate: null, releaseLabel: tbd ? "Sem data" : null, upcoming: tbd };
  }
  const iso = new Date(first * 1000).toISOString().slice(0, 10);
  const match = dates.find((d) => d.date === first) ?? null;
  const f = match ? fmt(match) : 0;
  const [y, m] = iso.split("-").map(Number);
  const label = f === 1 ? `${MONTHS[m - 1]} ${y}` : f === 2 ? String(y) : f >= 3 && f <= 6 ? `${f - 2}º tri ${y}` : dayLabel(iso);
  return { releaseDate: iso, releaseLabel: label, upcoming: iso > today() };
}

const TMDB_RELEASED = new Set(["Released", "Returning Series", "Ended", "Canceled"]);

export function tmdbRelease(date: string | undefined | null, status: string | undefined): Release {
  if (date) return { releaseDate: date, releaseLabel: dayLabel(date), upcoming: date > today() };
  const upcoming = !!status && !TMDB_RELEASED.has(status);
  return { releaseDate: null, releaseLabel: upcoming ? "Sem data" : null, upcoming };
}

/** Situação para a capa: "em breve" (com o rótulo) ou "acabou de lançar" (até a pessoa abrir) */
export function releaseState(i: { releaseDate: string | null; releaseLabel: string | null; awaitingRelease: boolean }) {
  if (!i.awaitingRelease) return null;
  if (!i.releaseDate || i.releaseDate > today()) return { kind: "soon" as const, label: i.releaseLabel ?? "Em breve" };
  return { kind: "new" as const, label: i.releaseLabel ?? "" };
}

/** Campos do item a partir do lançamento. Só liga o "aguardando"; quem desliga é a pessoa abrindo o item. */
export function releaseFields(r: Release) {
  return { releaseDate: r.releaseDate, releaseLabel: r.releaseLabel, ...(r.upcoming ? { awaitingRelease: true } : {}) };
}
