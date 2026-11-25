import { useNavigate } from "react-router";
import { Button } from "../../components/ui/Button";
import { PlayIcon } from "../../components/ui/icons";
import { formatDuration } from "../../lib/format";
import type { CourseCard } from "../../lib/ipc";
import { coverFor } from "../catalog/covers";
import { watchPath } from "../catalog/CoursePage";
import { plural } from "../catalog/labels";
import { useCourse } from "../catalog/useCatalog";
import { firstLesson } from "./featured";

/** Altura do hero: 38% da janela (≤ 40%), entre 208 px e 420 px. */
export const HERO_HEIGHT = "h-[clamp(208px,38vh,420px)]";

/**
 * Hero da página inicial: o curso em destaque, só com dados reais do catálogo.
 * Composição (container query no próprio hero):
 *   - imagem à direita (60% largo / 50% compacto), recortada pelo ponto focal de `covers.ts`;
 *   - degradê de leitura (`bg-hero-read`, exceção única) sobre a imagem; o texto fica sempre na
 *     faixa sólida dele ou sobre o marinho puro;
 *   - texto à esquerda: rótulo, título expandido, informações, primeiro módulo, ações;
 *   - barra amarela de 3 px na base, só sob a coluna do texto.
 * Sem histórico (até a Etapa 6): rótulo "Em destaque" e "Começar curso". Nada de progresso.
 */
export function HomeHero({ course }: { course: CourseCard }) {
  const nav = useNavigate();
  const detail = useCourse(course.driveId);
  const lesson = detail.data ? firstLesson(detail.data) : null;
  const firstModule = detail.data?.modules[0];
  const cover = coverFor(course);
  const meta = [
    course.modules ? plural(course.modules, "módulo", "módulos") : null,
    plural(course.lessons, "aula", "aulas"),
    course.durationMs > 0 ? formatDuration(course.durationMs) : null,
    course.declaredHours ? `carga declarada ${course.declaredHours.toLocaleString("pt-BR")} h` : null,
  ].filter((x): x is string => !!x);

  return (
    <section aria-label="Curso em destaque" className={`@container relative isolate overflow-hidden border border-border bg-canvas ${HERO_HEIGHT}`}>
      <div className="absolute inset-y-0 right-0 w-1/2 @3xl:w-[60%]" aria-hidden="true">
        {cover.src ? (
          <img
            src={cover.src}
            alt=""
            decoding="async"
            fetchPriority="high"
            draggable={false}
            data-hero-image=""
            className="size-full object-cover"
            style={{ objectPosition: cover.heroPosition }}
          />
        ) : (
          // Sem imagem disponível: bloco neutro (o degradê de leitura continua por cima).
          <div data-hero-image="" data-cover-fallback="" className="size-full bg-surface-raised" />
        )}
        <div className="bg-hero-read absolute inset-0" />
      </div>

      <div className="relative flex h-full max-w-[60%] flex-col justify-center px-6 py-4 @3xl:max-w-[48%] @3xl:px-10 @3xl:py-7">
        <p className="font-data text-micro uppercase text-fg-subtle">
          Em destaque{course.number && <span className="text-accent"> · Curso {course.number}</span>}
        </p>
        <h2 className="font-display mt-2 line-clamp-2 text-[clamp(1.5rem,2.5vw,2.75rem)] leading-[1.04] tracking-[-0.025em] text-fg @3xl:mt-3 @3xl:line-clamp-3">
          {course.title}
        </h2>
        <ul className="font-data mt-2 flex flex-wrap items-center gap-x-2 text-meta text-fg-muted @3xl:mt-3" aria-label="Informações do curso">
          {meta.map((m, i) => (
            <li key={m} className="flex items-center gap-2">
              {i > 0 && (
                <span aria-hidden="true" className="text-fg-subtle">
                  ·
                </span>
              )}
              {m}
            </li>
          ))}
        </ul>
        {firstModule && (
          <p className="mt-2 hidden truncate text-body-sm text-fg-muted @3xl:block [@media(max-height:720px)]:hidden">
            Primeiro módulo: <span className="text-fg">{firstModule.title}</span>
          </p>
        )}
        <div className="mt-3.5 flex flex-wrap gap-2.5 @3xl:mt-5">
          {(detail.isPending || lesson) && (
            <Button
              variant="accent"
              icon={<PlayIcon width={16} height={16} />}
              loading={detail.isPending}
              onClick={() => lesson && nav(watchPath(course.driveId, lesson.driveId))}
            >
              Começar curso
            </Button>
          )}
          <Button variant="secondary" onClick={() => nav(`/curso/${encodeURIComponent(course.driveId)}`, { state: { fromLibrary: true } })}>
            Ver curso
          </Button>
        </div>
      </div>

      <span aria-hidden="true" className="absolute bottom-0 left-0 h-[3px] w-1/2 bg-accent @3xl:w-[40%]" />
    </section>
  );
}
