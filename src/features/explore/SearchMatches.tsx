import type { ReactNode } from "react";
import { Link } from "react-router";
import { fold } from "../catalog/search";
import { AREAS, areaIndex, type Area, type Subarea } from "../knowledge/areas";
import type { Trail } from "../knowledge/model";
import { TRAILS, trailIndex } from "../knowledge/trails";
import { useKnowledge } from "../knowledge/useKnowledge";
import { libraryFilterPath } from "./AreaPage";

const words = (q: string) => fold(q).split(/\s+/).filter(Boolean);
const hits = (q: string, ...texts: (string | undefined)[]) => {
  const w = words(q);
  const hay = fold(texts.filter(Boolean).join(" "));
  return w.length > 0 && w.every((x) => hay.includes(x));
};

/** Trilhas cujo nome ou objetivo contém todas as palavras da busca. */
export const searchTrails = (q: string): Trail[] => TRAILS.filter((t) => hits(q, t.name, t.objective));

/** Áreas (e subáreas) cujo nome ou descrição contém todas as palavras da busca. */
export function searchAreas(q: string): { area: Area; subareas: Subarea[] }[] {
  return AREAS.flatMap((area) => {
    const subareas = area.subareas.filter((s) => hits(q, s.name, s.description));
    return hits(q, area.name, area.description) || subareas.length ? [{ area, subareas }] : [];
  });
}

/**
 * Com busca ativa, duas linhas compactas acima da grade de cursos: Trilhas e Áreas — só quando
 * houver resultado. A grade de cursos continua igual (e também procura por área e subárea).
 */
export function SearchMatches({ q }: { q: string }) {
  const k = useKnowledge();
  const trails = searchTrails(q);
  const areas = searchAreas(q);
  if (!trails.length && !areas.length) return null;
  return (
    <section aria-label="Trilhas e áreas encontradas" className="space-y-3 px-10 pt-6">
      {trails.length > 0 && (
        <ResultRow label="Trilhas" count={trails.length}>
          {trails.map((t) => (
            <li key={t.slug}>
              <Link to={`/trilhas/${t.slug}`} className={chip}>
                <span aria-hidden="true" className="font-display text-accent">
                  {trailIndex(t)}
                </span>
                {t.name}
              </Link>
            </li>
          ))}
        </ResultRow>
      )}
      {areas.length > 0 && (
        <ResultRow label="Áreas" count={areas.reduce((n, a) => n + Math.max(1, a.subareas.length), 0)}>
          {areas.flatMap(({ area, subareas }) => {
            const empty = k.inArea(area.id).length === 0;
            if (!subareas.length) {
              return [
                <li key={area.id}>
                  <Link to={`/areas/${area.id}`} className={chip}>
                    <span aria-hidden="true" className="font-display text-accent">
                      {areaIndex(area)}
                    </span>
                    {area.name}
                    {empty && <span className="font-data text-micro uppercase text-fg-subtle">Em breve</span>}
                  </Link>
                </li>,
              ];
            }
            return subareas.map((s) => (
              <li key={s.id}>
                <Link to={k.inSubarea(s.id).length ? libraryFilterPath(area.id, s.id) : `/areas/${area.id}`} className={chip}>
                  <span className="text-fg-subtle">{area.short} ›</span>
                  {s.name}
                </Link>
              </li>
            ));
          })}
        </ResultRow>
      )}
    </section>
  );
}

const chip =
  "inline-flex h-9 items-center gap-2 border border-border-strong px-3 text-sm font-bold text-fg transition-fast hover:border-fg hover:bg-surface-hover";

function ResultRow({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h2 className="font-data w-20 shrink-0 text-micro uppercase text-fg-subtle">
        {label} <span className="tabular-nums text-fg-muted">{count}</span>
      </h2>
      <ul className="flex flex-wrap gap-2" aria-label={label}>
        {children}
      </ul>
    </div>
  );
}
