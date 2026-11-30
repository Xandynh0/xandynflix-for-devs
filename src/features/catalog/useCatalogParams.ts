import { useSearchParams } from "react-router";
import { DURATION_LABEL, SORT_LABEL, type DurationFilter, type SortKey } from "./search";

const SORTS = Object.keys(SORT_LABEL) as SortKey[];
const DURATIONS = Object.keys(DURATION_LABEL) as DurationFilter[];

/**
 * Busca, duração, área/subárea e ordenação do catálogo — na URL (`q`, `duracao`, `area`,
 * `subarea`, `ordem`), para que voltar de um
 * curso preserve o contexto. Fonte única: a busca da barra superior e a grade de cursos leem e
 * escrevem os mesmos parâmetros.
 */
export function useCatalogParams() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const sort = (SORTS.includes(params.get("ordem") as SortKey) ? params.get("ordem") : "numero") as SortKey;
  const dur = (DURATIONS.includes(params.get("duracao") as DurationFilter) ? params.get("duracao") : "todos") as DurationFilter;
  // Área/subárea: valores desconhecidos são ignorados pelo filtro (ver `filterAndSort`).
  const area = params.get("area") ?? "";
  const subarea = area ? (params.get("subarea") ?? "") : "";

  const set = (key: string, value: string, fallback: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (value && value !== fallback) n.set(key, value);
        else n.delete(key);
        return n;
      },
      { replace: true },
    );

  return {
    q,
    sort,
    dur,
    area,
    subarea,
    /** Há busca digitada (o hero se recolhe para os resultados ficarem à vista). */
    searching: q.trim() !== "",
    setQuery: (v: string) => set("q", v, ""),
    setSort: (v: SortKey) => set("ordem", v, "numero"),
    setDuration: (v: DurationFilter) => set("duracao", v, "todos"),
    /** Trocar a área limpa a subárea (ela pertence à área anterior). */
    setArea: (v: string) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          if (v) n.set("area", v);
          else n.delete("area");
          n.delete("subarea");
          return n;
        },
        { replace: true },
      ),
    setSubarea: (v: string) => set("subarea", v, ""),
    /** Limpa busca, duração, área e subárea; mantém a ordenação escolhida. */
    clearFilters: () => setParams(new URLSearchParams(sort !== "numero" ? { ordem: sort } : {}), { replace: true }),
  };
}

export const SORT_KEYS = SORTS;
export const DURATION_KEYS = DURATIONS;
