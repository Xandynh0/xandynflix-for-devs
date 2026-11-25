import { useMemo } from "react";
import { Link } from "react-router";
import { Button } from "../../components/ui/Button";
import { SegmentedControl, Select } from "../../components/ui/form";
import { Notice } from "../../components/ui/Surface";
import { formatDuration } from "../../lib/format";
import { toAppError, type CourseCard } from "../../lib/ipc";
import { CourseCover } from "./CourseCover";
import { plural } from "./labels";
import { DURATION_LABEL, filterAndSort, SORT_LABEL } from "./search";
import { useCatalogParams, DURATION_KEYS, SORT_KEYS } from "./useCatalogParams";
import { useCourses } from "./useCatalog";

const DURATION_OPTIONS = DURATION_KEYS.map((d) => ({ value: d, label: DURATION_LABEL[d] }));

/**
 * "Meus cursos": duração, ordenação e a grade. A busca fica na barra superior da página inicial;
 * busca, duração e ordenação vivem na URL (`useCatalogParams`): voltar de um curso preserva o contexto.
 */
export function LibraryCatalog() {
  const { q, sort, dur, setSort, setDuration, clearFilters } = useCatalogParams();
  const courses = useCourses();

  const shown = useMemo(() => filterAndSort(courses.data ?? [], q, sort, dur), [courses.data, q, sort, dur]);
  const total = courses.data?.length ?? 0;
  const filtering = q.trim() !== "" || dur !== "todos";

  return (
    <section className="px-10 pb-14 pt-7" aria-label="Cursos">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-border pb-3">
        <div className="flex items-baseline gap-4">
          <h2 className="font-display text-section text-fg">Meus cursos</h2>
          {courses.data && (
            <p className="font-data text-meta text-fg-subtle" aria-live="polite">
              {filtering ? `${shown.length} de ${plural(total, "curso", "cursos")}` : plural(total, "curso", "cursos")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <SegmentedControl label="Duração" options={DURATION_OPTIONS} value={dur} onChange={setDuration} />
          <label className="font-data flex items-center gap-2 text-micro uppercase text-fg-subtle">
            Ordenar por
            <Select aria-label="Ordenar por" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              {SORT_KEYS.map((s) => (
                <option key={s} value={s}>
                  {SORT_LABEL[s]}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </div>

      {courses.isPending && (
        <ul className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-x-6 gap-y-6" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="skeleton aspect-video" />
          ))}
        </ul>
      )}
      {courses.error && (
        <div className="mt-6 flex items-center gap-3">
          <Notice tone="danger">{toAppError(courses.error).message}</Notice>
          <Button size="sm" onClick={() => courses.refetch()}>
            Tentar novamente
          </Button>
        </div>
      )}

      {courses.data && (
        <>
          {total === 0 && (
            <p className="mt-6 text-sm text-fg-muted">
              Nenhum curso na biblioteca ainda. Sincronize a pasta para montar o catálogo.
            </p>
          )}
          {total > 0 && shown.length === 0 && (
            <div className="mt-6 text-sm text-fg-muted">
              <p>{q.trim() ? `Nenhum curso corresponde a “${q.trim()}”.` : "Nenhum curso nesta faixa de duração."}</p>
              <Button size="sm" variant="ghost" className="mt-2 -ml-3" onClick={clearFilters}>
                Limpar filtros
              </Button>
            </div>
          )}
          <ul className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-x-6">
            {shown.map((c) => (
              <CourseTile key={c.driveId} c={c} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function CourseTile({ c }: { c: CourseCard }) {
  return (
    <li className="border-b border-border">
      <Link
        to={`/curso/${encodeURIComponent(c.driveId)}`}
        state={{ fromLibrary: true }}
        className="group block pt-4 transition-fast"
      >
        <CourseCover course={c} />
        <span className="flex items-start gap-4 py-4">
          <span className="w-10 shrink-0 pt-0.5 text-right text-2xl font-extrabold leading-none tabular-nums text-fg-subtle transition-fast group-hover:text-accent">
            {c.number ?? "–"}
          </span>
          <span className="min-w-0">
            {c.collection && <span className="block text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">{c.collection}</span>}
            <span className="line-clamp-2 font-semibold leading-snug text-fg group-hover:underline group-hover:underline-offset-4">{c.title}</span>
            <span className="mt-1 block text-xs text-fg-subtle tabular-nums">
              {[
                c.modules ? plural(c.modules, "módulo", "módulos") : null,
                plural(c.lessons, "aula", "aulas"),
                c.durationMs > 0 ? formatDuration(c.durationMs) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}
