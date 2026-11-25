import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { ArrowLeftIcon, ChevronRightIcon, PlayIcon } from "../../components/ui/icons";
import { ErrorState, Skeleton } from "../../components/ui/states";
import { Notice, Tag } from "../../components/ui/Surface";
import { formatBytes, formatDuration } from "../../lib/format";
import { toAppError, type LessonView, type MaterialGroupView, type MaterialView, type ModuleView } from "../../lib/ipc";
import { firstLesson } from "../home/featured";
import { CourseCover } from "./CourseCover";
import { courseViewState, type FromPlayer } from "./courseViewState";
import { MATERIAL_LABEL, plural, TAG_LABEL } from "./labels";
import { useCourse } from "./useCatalog";

const scroller = () => document.querySelector("main");

function scrollTop() {
  // Não retornar o valor: no Chromium atual scrollTo() devolve uma Promise.
  void scroller()?.scrollTo?.({ top: 0 });
}

export const watchPath = (courseId: string, lessonId: string) => `/assistir/${encodeURIComponent(courseId)}/${encodeURIComponent(lessonId)}`;

export function CoursePage() {
  const { courseId } = useParams();
  const nav = useNavigate();
  const loc = useLocation();
  const detail = useCourse(courseId);
  // Voltando do player: módulos que estavam abertos + o caminho até a aula que estava tocando.
  const fromPlayer = (loc.state as { fromPlayer?: FromPlayer } | null)?.fromPlayer;
  const [open, setOpen] = useState<Set<string> | null>(() => {
    const saved = courseId ? courseViewState.get(courseId) : undefined;
    if (!fromPlayer) return null;
    return new Set([...(saved?.open ?? []), ...fromPlayer.modulePath]);
  });
  const placedFor = useRef<string | null>(null);

  // Primeiro módulo aberto por padrão.
  useEffect(() => {
    if (detail.data && open === null) setOpen(new Set(detail.data.modules.slice(0, 1).map((m) => m.driveId)));
  }, [detail.data, open]);

  // Posição da página: do topo ao abrir; ao voltar do player, o mesmo lugar (mesma aula) ou a
  // aula que estava tocando (se o usuário avançou para outra dentro do player).
  useEffect(() => {
    if (!detail.data || !courseId || placedFor.current === courseId) return;
    placedFor.current = courseId;
    if (!fromPlayer) return scrollTop();
    const saved = courseViewState.get(courseId);
    if (saved && saved.lessonId === fromPlayer.lessonId) {
      void scroller()?.scrollTo?.({ top: saved.scrollTop });
      return;
    }
    const row = [...document.querySelectorAll<HTMLElement>("[data-lesson-id]")].find((el) => el.dataset.lessonId === fromPlayer.lessonId);
    void row?.scrollIntoView?.({ block: "center" });
  }, [detail.data, courseId, fromPlayer]);

  const back = () => ((loc.state as { fromLibrary?: boolean } | null)?.fromLibrary ? nav(-1) : nav("/"));
  const allIds = (mods: ModuleView[]): string[] => mods.flatMap((m) => [m.driveId, ...allIds(m.modules)]);

  return (
    <div className="px-10 pb-16 pt-6 animate-fade-up">
      {/* Conteúdo limitado a 1152 px e centralizado na área à direita da sidebar (telas grandes). */}
      <div className="mx-auto max-w-6xl">
      <Button variant="ghost" size="sm" className="-ml-3" icon={<ArrowLeftIcon width={16} height={16} />} onClick={back}>
        Voltar à biblioteca
      </Button>

      {detail.isPending && (
        <div className="mt-4 max-w-6xl" aria-hidden="true">
          <Skeleton className="h-52" />
          <Skeleton className="mt-8 h-14" />
          <Skeleton className="mt-2 h-14" />
        </div>
      )}
      {detail.error && (
        <ErrorState
          className="mt-6"
          title="Não foi possível abrir o curso."
          message={toAppError(detail.error).message}
          onRetry={() => detail.refetch()}
          retrying={detail.isFetching}
        />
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
        const watch: Watch = {
          courseId: course.driveId,
          current: fromPlayer?.lessonId ?? null,
          remember: (lessonId) => courseViewState.set(course.driveId, { open: [...expanded], scrollTop: scroller()?.scrollTop ?? 0, lessonId }),
        };
        const start = course.lessons > 0 ? firstLesson(detail.data) : null;
        return (
          <>
            <header className="@container mt-4 max-w-6xl border border-border bg-surface">
              <div className="grid @3xl:grid-cols-[minmax(0,1fr)_minmax(0,40%)]">
                <div className="flex min-w-0 flex-col justify-center p-6 @3xl:p-8">
                  <p className="font-data text-micro uppercase text-fg-subtle">
                    Curso{course.number && <span className="text-accent"> {course.number}</span>}
                  </p>
                  <h1 className="font-display mt-3 text-[clamp(1.75rem,2.8vw,2.75rem)] leading-[1.05] tracking-[-0.025em] text-fg [overflow-wrap:anywhere]">
                    {course.title}
                  </h1>
                  <p className="font-data mt-4 text-meta text-fg-muted tabular-nums">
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
                    <p className="mt-1.5 text-xs text-fg-subtle">{plural(course.lessonsWithoutDuration, "aula sem duração informada pelo Drive", "aulas sem duração informada pelo Drive")}</p>
                  )}
                  {course.lessons === 0 && (
                    <Notice tone="info" className="mt-5">
                      Este curso não tem aulas disponíveis para assistir.
                    </Notice>
                  )}
                  {start && (
                    <div className="mt-6">
                      <Button
                        variant="accent"
                        icon={<PlayIcon width={16} height={16} />}
                        onClick={() => {
                          // Mesmo caminho do "Assistir" da primeira aula: guarda o lugar da página (só em memória).
                          watch.remember(start.driveId);
                          nav(watchPath(course.driveId, start.driveId));
                        }}
                      >
                        Começar curso
                      </Button>
                    </div>
                  )}
                </div>
                <div className="relative hidden min-h-52 border-l border-border @3xl:block">
                  <CourseCover course={course} fill />
                </div>
              </div>
            </header>

            {modules.length > 0 && (
              <div className="mt-10 flex max-w-6xl items-end justify-between border-b border-border pb-3">
                <h2 className="flex items-baseline gap-3">
                  <span className="font-display text-section text-fg">Módulos</span>
                  <span className="font-data text-meta text-fg-subtle">{modules.length}</span>
                </h2>
                <Button size="sm" variant="ghost" onClick={() => setOpen(allOpen ? new Set() : new Set(ids))}>
                  {allOpen ? "Recolher todos" : "Expandir todos"}
                </Button>
              </div>
            )}

            <div className="max-w-6xl">
              {lessons.length > 0 && (
                <section aria-label="Aulas do curso" className={`border-b border-border py-5 ${modules.length === 0 ? "mt-10" : ""}`}>
                  <h2 className="font-display text-section text-fg">Aulas</h2>
                  <LessonList lessons={lessons} watch={watch} />
                </section>
              )}
              {modules.map((m) => (
                <ModuleSection key={m.driveId} m={m} expanded={expanded} toggle={toggle} depth={0} watch={watch} />
              ))}
              {(materials.length > 0 || groups.length > 0) && (
                <section aria-label="Materiais do curso" className="pt-8">
                  <h2 className="font-display text-section text-fg">Materiais do curso</h2>
                  <Materials items={materials} groups={groups} />
                </section>
              )}
            </div>
          </>
        );
      })()}
      </div>
    </div>
  );
}

type Watch = { courseId: string; current: string | null; remember: (lessonId: string) => void };

function ModuleSection({
  m,
  expanded,
  toggle,
  depth,
  watch,
}: {
  m: ModuleView;
  expanded: Set<string>;
  toggle: (id: string) => void;
  depth: number;
  watch: Watch;
}) {
  const isOpen = expanded.has(m.driveId);
  const bodyId = `mod-${m.driveId}`;
  return (
    <section className={`border-b border-border ${depth > 0 ? "ml-6 border-l pl-4" : ""}`} aria-label={`Módulo ${m.number ?? ""} ${m.title}`.replace(/\s+/g, " ").trim()}>
      <h3>
        <button
          aria-expanded={isOpen}
          aria-controls={bodyId}
          onClick={() => toggle(m.driveId)}
          className="group flex w-full items-center gap-4 py-4 pr-3 text-left transition-fast hover:bg-surface-raised/60"
        >
          <ChevronRightIcon width={16} height={16} className={`ml-3 shrink-0 transition-base ${isOpen ? "rotate-90 text-accent" : "text-fg-subtle group-hover:text-fg"}`} />
          {/* "Módulo N" + título formam o nome do botão (texto contíguo, verificado nos testes). */}
          <span className="font-data flex w-16 shrink-0 flex-col leading-none">
            <span className="text-micro uppercase text-fg-subtle">Módulo{m.number ? " " : ""}</span>
            {m.number && <span className={`mt-1.5 text-[22px] tabular-nums ${isOpen ? "text-fg" : "text-fg-muted"}`}>{m.number}</span>}
          </span>
          <span className="min-w-0 flex-1 text-[15px] font-bold text-fg [overflow-wrap:anywhere]">{m.title}</span>
          <span className="font-data shrink-0 text-meta text-fg-subtle tabular-nums">
            {[plural(m.lessonCount, "aula", "aulas"), m.durationMs > 0 ? formatDuration(m.durationMs) : null].filter(Boolean).join(" · ")}
          </span>
        </button>
      </h3>
      {isOpen && (
        <div id={bodyId} className="pb-5 pl-9">
          <LessonList lessons={m.lessons} watch={watch} />
          {(m.materials.length > 0 || m.groups.length > 0) && (
            <div className="mt-4 pl-3">
              <p className="font-data text-micro uppercase text-fg-subtle">Materiais do módulo</p>
              <Materials items={m.materials} groups={m.groups} />
            </div>
          )}
          {m.modules.map((s) => (
            <ModuleSection key={s.driveId} m={s} expanded={expanded} toggle={toggle} depth={depth + 1} watch={watch} />
          ))}
        </div>
      )}
    </section>
  );
}

function LessonList({ lessons, watch }: { lessons: LessonView[]; watch: Watch }) {
  if (!lessons.length) return null;
  return (
    <ol className="mt-1">
      {lessons.map((l) => {
        const returned = watch.current === l.driveId;
        return (
          <li
            key={l.driveId}
            data-lesson-id={l.driveId}
            data-returned={returned || undefined}
            // Aula que voltou do player (só nesta sessão): barra amarela de 3 px à esquerda, sem texto.
            className={`border-t border-border/60 first:border-t-0 ${returned ? "bg-surface shadow-bar-start" : ""}`}
          >
            <Link
              to={watchPath(watch.courseId, l.driveId)}
              onClick={() => watch.remember(l.driveId)}
              aria-label={`Assistir ${l.number ? `aula ${l.number}: ` : ""}${l.title}`}
              className="group flex items-baseline gap-4 px-3 py-3 transition-fast hover:bg-surface-raised"
            >
              <span className="font-data w-[3.75rem] shrink-0 text-meta tabular-nums text-fg-subtle">{l.number ?? ""}</span>
              <span className="min-w-0 flex-1 text-sm text-fg [overflow-wrap:anywhere]">
                {l.title}
                {l.tags.map((t) => (
                  <Tag key={t} className="ml-2 align-middle">
                    {TAG_LABEL[t] ?? t}
                  </Tag>
                ))}
              </span>
              <span className="font-data shrink-0 text-meta tabular-nums text-fg-subtle">{l.durationMs != null ? formatDuration(l.durationMs) : "—"}</span>
              <span className="flex shrink-0 items-center gap-1.5 self-center text-xs font-bold text-fg-muted transition-fast group-hover:text-accent group-focus-visible:text-accent">
                <PlayIcon width={12} height={12} />
                Assistir
              </span>
            </Link>
            {l.attachments.length > 0 && (
              <ul className="mb-3 ml-[5.5rem] mr-3 space-y-1" aria-label={`Anexos de ${l.title}`}>
                {l.attachments.map((a) => (
                  <CourseMaterialRow key={a.driveId} a={a} />
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function Materials({ items, groups }: { items: MaterialView[]; groups: MaterialGroupView[] }) {
  return (
    <ul className="mt-2 space-y-1.5">
      {items.map((a) => (
        <CourseMaterialRow key={a.driveId} a={a} />
      ))}
      {groups.map((g) => (
        <li key={g.driveId}>
          <p className="mt-3 text-xs font-bold text-fg-muted">{g.title}</p>
          <ul className="mt-1.5 space-y-1.5">
            {g.materials.map((a) => (
              <CourseMaterialRow key={a.driveId} a={a} />
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/** Material na página do curso (Etapa 5.6): tipo em selo, nome e tamanho em mono. */
function CourseMaterialRow({ a }: { a: MaterialView }) {
  return (
    <li className="flex min-w-0 items-center gap-3 text-sm">
      <Tag className="shrink-0">{MATERIAL_LABEL[a.kind ?? "other"] ?? "Arquivo"}</Tag>
      <span className="min-w-0 truncate text-fg-muted">{a.title}</span>
      {a.size ? <span className="font-data shrink-0 text-meta tabular-nums text-fg-subtle">{formatBytes(a.size)}</span> : null}
    </li>
  );
}
