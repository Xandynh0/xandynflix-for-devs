import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { Notice } from "../../components/ui/Surface";
import { formatDuration } from "../../lib/format";
import { toAppError, type CourseCard } from "../../lib/ipc";
import { plural } from "./labels";
import { DURATION_LABEL, filterAndSort, SORT_LABEL, type DurationFilter, type SortKey } from "./search";
import { useCourses } from "./useCatalog";

const SORTS = Object.keys(SORT_LABEL) as SortKey[];
const DURATIONS = Object.keys(DURATION_LABEL) as DurationFilter[];

/** Biblioteca de cursos. Busca, filtro e ordenação ficam na URL: voltar de um curso preserva o contexto. */
export function LibraryCatalog() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const sort = (SORTS.includes(params.get("ordem") as SortKey) ? params.get("ordem") : "numero") as SortKey;
  const dur = (DURATIONS.includes(params.get("duracao") as DurationFilter) ? params.get("duracao") : "todos") as DurationFilter;
  const courses = useCourses();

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

  const shown = useMemo(() => filterAndSort(courses.data ?? [], q, sort, dur), [courses.data, q, sort, dur]);
  const total = courses.data?.length ?? 0;
  const filtering = q.trim() !== "" || dur !== "todos";

  return (
    <section className="px-10 pb-14 pt-8" aria-label="Cursos">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label="Buscar cursos"
          placeholder="Buscar curso…"
          value={q}
          onChange={(e) => set("q", e.target.value, "")}
          className="h-10 w-72 rounded-md border border-border bg-surface px-3 text-sm text-fg placeholder:text-fg-subtle transition-fast focus:border-border-strong"
        />
        <div role="group" aria-label="Duração" className="flex rounded-md border border-border p-0.5">
          {DURATIONS.map((d) => (
            <button
              key={d}
              aria-pressed={dur === d}
              onClick={() => set("duracao", d, "todos")}
              className={`h-8 rounded-sm px-3 text-xs font-semibold transition-fast ${dur === d ? "bg-surface-raised text-fg" : "text-fg-subtle hover:text-fg"}`}
            >
              {DURATION_LABEL[d]}
            </button>
          ))}
        </div>
        <label className="ml-auto flex items-center gap-2 text-xs text-fg-subtle">
          Ordenar por
          <select
            aria-label="Ordenar por"
            value={sort}
            onChange={(e) => set("ordem", e.target.value, "numero")}
            className="h-9 rounded-md border border-border bg-surface px-2 text-sm text-fg"
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {SORT_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {courses.isPending && (
        <ul className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-x-6 gap-y-2" aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => (
            <li key={i} className="skeleton h-20 rounded-md" />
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
          <p className="mt-5 text-xs text-fg-subtle" aria-live="polite">
            {filtering ? `${shown.length} de ${plural(total, "curso", "cursos")}` : plural(total, "curso", "cursos")}
          </p>
          {total === 0 && (
            <p className="mt-6 text-sm text-fg-muted">
              Nenhum curso na biblioteca ainda. Sincronize a pasta para montar o catálogo.
            </p>
          )}
          {total > 0 && shown.length === 0 && (
            <div className="mt-6 text-sm text-fg-muted">
              <p>{q.trim() ? `Nenhum curso corresponde a “${q.trim()}”.` : "Nenhum curso nesta faixa de duração."}</p>
              <Button
                size="sm"
                variant="ghost"
                className="mt-2 -ml-3"
                onClick={() => setParams(new URLSearchParams(sort !== "numero" ? { ordem: sort } : {}), { replace: true })}
              >
                Limpar filtros
              </Button>
            </div>
          )}
          <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-x-6">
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
        className="group flex items-start gap-4 py-4 transition-fast"
      >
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
      </Link>
    </li>
  );
}
