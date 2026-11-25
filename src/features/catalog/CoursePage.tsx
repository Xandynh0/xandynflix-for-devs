import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { ChevronRightIcon } from "../../components/ui/icons";
import { Notice } from "../../components/ui/Surface";
import { formatBytes, formatDuration } from "../../lib/format";
import { toAppError, type LessonView, type MaterialGroupView, type MaterialView, type ModuleView } from "../../lib/ipc";
import { MATERIAL_LABEL, plural, TAG_LABEL } from "./labels";
import { useCourse } from "./useCatalog";

function scrollTop() {
  // Não retornar o valor: no Chromium atual scrollTo() devolve uma Promise.
  void document.querySelector("main")?.scrollTo?.({ top: 0 });
}

export function CoursePage() {
  const { courseId } = useParams();
  const nav = useNavigate();
  const loc = useLocation();
  const detail = useCourse(courseId);
  const [open, setOpen] = useState<Set<string> | null>(null);

  useEffect(scrollTop, [courseId]);
  // Primeiro módulo aberto por padrão.
  useEffect(() => {
    if (detail.data && open === null) setOpen(new Set(detail.data.modules.slice(0, 1).map((m) => m.driveId)));
  }, [detail.data, open]);

  const back = () => ((loc.state as { fromLibrary?: boolean } | null)?.fromLibrary ? nav(-1) : nav("/"));
  const allIds = (mods: ModuleView[]): string[] => mods.flatMap((m) => [m.driveId, ...allIds(m.modules)]);

  return (
    <div className="px-10 pb-16 pt-8 animate-fade-up">
      <button onClick={back} className="text-sm font-semibold text-fg-subtle transition-fast hover:text-fg">
        ← Biblioteca
      </button>

      {detail.isPending && <div className="skeleton mt-6 h-40 rounded-lg" aria-hidden="true" />}
      {detail.error && (
        <Notice tone="danger" className="mt-6">
          {toAppError(detail.error).message}
        </Notice>
      )}

      {detail.data && (() => {
        const { course, modules, lessons, materials, groups } = detail.data;
        const expanded = open ?? new Set<string>();
        const toggle = (id: string) =>
          setOpen((s) => {
            const n = new Set(s ?? []);
            if (n.has(id)) n.delete(id);
            else n.add(id);
            return n;
          });
        const ids = allIds(modules);
        const allOpen = ids.length > 0 && ids.every((i) => expanded.has(i));
        return (
          <>
            <header className="mt-6 max-w-4xl">
              {course.number && <p className="text-xs font-semibold uppercase tracking-[0.14em] text-fg-subtle">Curso {course.number}</p>}
              <h1 className="mt-1 text-4xl font-extrabold leading-tight tracking-[-0.03em]">{course.title}</h1>
              <p className="mt-3 text-sm text-fg-muted tabular-nums">
                {[
                  course.modules ? plural(course.modules, "módulo", "módulos") : null,
                  plural(course.lessons, "aula", "aulas"),
                  course.durationMs > 0 ? formatDuration(course.durationMs) : null,
                  course.declaredHours ? `carga declarada ${course.declaredHours.toLocaleString("pt-BR")} h` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {course.lessonsWithoutDuration > 0 && (
                <p className="mt-1 text-xs text-fg-subtle">{plural(course.lessonsWithoutDuration, "aula sem duração informada pelo Drive", "aulas sem duração informada pelo Drive")}</p>
              )}
            </header>

            {modules.length > 0 && (
              <div className="mt-8 flex max-w-4xl items-center justify-between border-b border-border pb-3">
                <h2 className="text-sm font-semibold text-fg-muted">Módulos</h2>
                <Button size="sm" variant="ghost" onClick={() => setOpen(allOpen ? new Set() : new Set(ids))}>
                  {allOpen ? "Recolher todos" : "Expandir todos"}
                </Button>
              </div>
            )}

            <div className="max-w-4xl">
              {lessons.length > 0 && (
                <section aria-label="Aulas do curso" className="border-b border-border py-4">
                  <h2 className="text-sm font-semibold text-fg-muted">Aulas</h2>
                  <LessonList lessons={lessons} />
                </section>
              )}
              {modules.map((m) => (
                <ModuleSection key={m.driveId} m={m} expanded={expanded} toggle={toggle} depth={0} />
              ))}
              {(materials.length > 0 || groups.length > 0) && (
                <section aria-label="Materiais do curso" className="py-6">
                  <h2 className="text-sm font-semibold text-fg-muted">Materiais do curso</h2>
                  <Materials items={materials} groups={groups} />
                </section>
              )}
            </div>
          </>
        );
      })()}
    </div>
  );
}

function ModuleSection({ m, expanded, toggle, depth }: { m: ModuleView; expanded: Set<string>; toggle: (id: string) => void; depth: number }) {
  const isOpen = expanded.has(m.driveId);
  const bodyId = `mod-${m.driveId}`;
  return (
    <section className={`border-b border-border ${depth > 0 ? "ml-6" : ""}`} aria-label={`Módulo ${m.number ?? ""} ${m.title}`.replace(/\s+/g, " ").trim()}>
      <h3>
        <button
          aria-expanded={isOpen}
          aria-controls={bodyId}
          onClick={() => toggle(m.driveId)}
          className="group flex w-full items-center gap-3 py-4 text-left transition-fast"
        >
          <ChevronRightIcon width={16} height={16} className={`shrink-0 text-fg-subtle transition-base ${isOpen ? "rotate-90" : ""}`} />
          <span className="w-20 shrink-0 text-xs font-semibold uppercase tracking-wider text-fg-subtle">{m.number ? `Módulo ${m.number}` : "Módulo"}</span>
          <span className="min-w-0 flex-1 truncate font-semibold group-hover:text-fg">{m.title}</span>
          <span className="shrink-0 text-xs text-fg-subtle tabular-nums">
            {[plural(m.lessonCount, "aula", "aulas"), m.durationMs > 0 ? formatDuration(m.durationMs) : null].filter(Boolean).join(" · ")}
          </span>
        </button>
      </h3>
      {isOpen && (
        <div id={bodyId} className="pb-4 pl-7">
          <LessonList lessons={m.lessons} />
          {(m.materials.length > 0 || m.groups.length > 0) && (
            <div className="mt-3">
              <p className="text-xs font-semibold text-fg-subtle">Materiais do módulo</p>
              <Materials items={m.materials} groups={m.groups} />
            </div>
          )}
          {m.modules.map((s) => (
            <ModuleSection key={s.driveId} m={s} expanded={expanded} toggle={toggle} depth={depth + 1} />
          ))}
        </div>
      )}
    </section>
  );
}

function LessonList({ lessons }: { lessons: LessonView[] }) {
  if (!lessons.length) return null;
  return (
    <ol className="mt-1">
      {lessons.map((l) => (
        <li key={l.driveId} data-lesson-id={l.driveId} className="border-t border-border/60 py-2.5 first:border-t-0">
          <div className="flex items-baseline gap-3">
            <span className="w-12 shrink-0 text-xs tabular-nums text-fg-subtle">{l.number ?? ""}</span>
            <span className="min-w-0 flex-1 text-sm text-fg">
              {l.title}
              {l.tags.map((t) => (
                <span key={t} className="ml-2 inline-block rounded-sm border border-border px-1.5 py-px align-middle text-[11px] font-semibold text-fg-muted">
                  {TAG_LABEL[t] ?? t}
                </span>
              ))}
            </span>
            <span className="shrink-0 text-xs tabular-nums text-fg-subtle">{l.durationMs != null ? formatDuration(l.durationMs) : "—"}</span>
          </div>
          {l.attachments.length > 0 && (
            <ul className="ml-15 mt-1 space-y-0.5" aria-label={`Anexos de ${l.title}`}>
              {l.attachments.map((a) => (
                <MaterialRow key={a.driveId} a={a} />
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

function Materials({ items, groups }: { items: MaterialView[]; groups: MaterialGroupView[] }) {
  return (
    <ul className="mt-1.5 space-y-0.5">
      {items.map((a) => (
        <MaterialRow key={a.driveId} a={a} />
      ))}
      {groups.map((g) => (
        <li key={g.driveId}>
          <p className="mt-2 text-xs font-semibold text-fg-subtle">{g.title}</p>
          <ul className="space-y-0.5">
            {g.materials.map((a) => (
              <MaterialRow key={a.driveId} a={a} />
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function MaterialRow({ a }: { a: MaterialView }) {
  return (
    <li className="flex items-baseline gap-2 text-xs text-fg-muted">
      <span className="rounded-sm bg-surface-raised px-1.5 py-px font-semibold text-fg-subtle">{MATERIAL_LABEL[a.kind ?? "other"] ?? "Arquivo"}</span>
      <span className="truncate">{a.title}</span>
      {a.size ? <span className="text-fg-subtle tabular-nums">{formatBytes(a.size)}</span> : null}
    </li>
  );
}
