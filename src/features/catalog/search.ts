import type { CourseCard } from "../../lib/ipc";

/** Minúsculas, sem acentos e sem espaços nas pontas — para busca tolerante. */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

const collator = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });
export const naturalCompare = (a: string, b: string) => collator.compare(a, b);

export type SortKey = "numero" | "nome" | "duracao";
export type DurationFilter = "todos" | "curtos" | "medios" | "longos";

export const SORT_LABEL: Record<SortKey, string> = { numero: "Número", nome: "Nome (A–Z)", duracao: "Duração" };
export const DURATION_LABEL: Record<DurationFilter, string> = {
  todos: "Todos",
  curtos: "Até 5 h",
  medios: "5 a 10 h",
  longos: "Mais de 10 h",
};

const H = 3_600_000;

/** Cursos sem duração conhecida só aparecem em "Todos" (não inventamos duração). */
export function matchesDuration(ms: number, f: DurationFilter): boolean {
  if (f === "todos") return true;
  if (ms <= 0) return false;
  if (f === "curtos") return ms <= 5 * H;
  if (f === "medios") return ms > 5 * H && ms <= 10 * H;
  return ms > 10 * H;
}

/** Todas as palavras da busca precisam aparecer no título, número, coleção ou `extra` (sem acento). */
export function matchesQuery(c: CourseCard, q: string, extra = ""): boolean {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold([c.title, c.number ?? "", c.collection ?? "", extra].join(" "));
  return words.every((w) => hay.includes(w));
}

/** Valor do filtro de área para cursos visíveis sem classificação. */
export const UNCLASSIFIED = "nao-classificados";

/** Classificação usada pela busca e pelo filtro (área, subárea, código e nomes). */
export type Facets = (c: CourseCard) => { area: string; subarea: string; text: string } | null;

/**
 * Filtra e ordena. Com `facets`: a busca considera também código XF, área e subárea; `area` e
 * `subarea` restringem pela classificação (`UNCLASSIFIED` = só os não classificados).
 */
export function filterAndSort(
  courses: CourseCard[],
  q: string,
  sort: SortKey,
  dur: DurationFilter,
  { facets, area = "", subarea = "" }: { facets?: Facets; area?: string; subarea?: string } = {},
): CourseCard[] {
  const out = courses.filter((c) => {
    const f = facets?.(c) ?? null;
    if (area === UNCLASSIFIED ? f !== null : area && f?.area !== area) return false;
    if (subarea && area !== UNCLASSIFIED && f?.subarea !== subarea) return false;
    return matchesQuery(c, q, f?.text) && matchesDuration(c.durationMs, dur);
  });
  const byTitle = (a: CourseCard, b: CourseCard) => naturalCompare(a.title, b.title) || a.driveId.localeCompare(b.driveId);
  if (sort === "nome") return out.sort(byTitle);
  if (sort === "duracao") return out.sort((a, b) => b.durationMs - a.durationMs || byTitle(a, b));
  // número: ordem natural (2 < 10); sem número vão para o fim; empate pela ordem do catálogo
  return out.sort((a, b) => {
    if (a.number && b.number) return naturalCompare(a.number, b.number) || a.position - b.position;
    if (a.number) return -1;
    if (b.number) return 1;
    return a.position - b.position || byTitle(a, b);
  });
}
