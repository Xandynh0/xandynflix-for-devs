import { useEffect, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router";
import { ArrowLeftIcon } from "../../components/ui/icons";
import { Notice, Tag } from "../../components/ui/Surface";
import { toAppError, type CourseCard } from "../../lib/ipc";
import { CourseCover } from "../catalog/CourseCover";
import { plural } from "../catalog/labels";
import { formatDuration } from "../../lib/format";
import { areaById, areaIndex, type Area } from "../knowledge/areas";
import { COURSES } from "../knowledge/courses";
import { LEVEL_LABEL } from "../knowledge/model";
import { TRAILS } from "../knowledge/trails";
import { activeSubareas, codeOf, useFollowedTrail, useKnowledge, type Knowledge } from "../knowledge/useKnowledge";
import { TrailCard } from "../trails/TrailCard";
import { AreaArt } from "./AreaArt";
import { areaCovers } from "./ExplorePage";

/** Endereço da biblioteca já filtrada pela área/subárea. */
export const libraryFilterPath = (area: string, subarea?: string) => `/?${new URLSearchParams({ area, ...(subarea ? { subarea } : {}) })}`;

/**
 * Página de uma área: manchete no campo de cor da marca (sigla, arte, descrição e números), as
 * trilhas da área e uma faixa de cursos por subárea ativa. Áreas sem cursos mostram "Em breve".
 */
export function AreaPage() {
  const { areaId } = useParams();
  const area = areaById(areaId);
  const k = useKnowledge();
  if (!area) {
    return (
      <div className="px-10 pt-10">
        <Notice tone="info">Área não encontrada.</Notice>
        <Link to="/explorar" className="mt-4 inline-block text-sm font-bold underline underline-offset-4">
          Ver todas as áreas
        </Link>
      </div>
    );
  }
  return <AreaView key={area.id} area={area} k={k} />;
}

function AreaView({ area, k }: { area: Area; k: Knowledge }) {
  const courses = k.inArea(area.id);
  const subs = activeSubareas(k, area.id);
  const trails = TRAILS.filter((t) => t.area === area.id);
  const related = k.related(area.id);
  const unavailable = COURSES.filter((c) => c.area === area.id && k.unavailable.has(c.code));
  const followed = useFollowedTrail().trail;
  const covers = areaCovers(k, area, 6);
  const empty = !k.pending && courses.length === 0;
  // "Área › Subárea" na página do curso aponta para a faixa da subárea (#sub-…).
  const { hash } = useLocation();
  useEffect(() => {
    if (hash && !k.pending) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView?.({ block: "start" });
  }, [hash, k.pending]);

  return (
    <div className="pb-20 animate-fade-up">
      <div className="px-10 pt-6">
        <Link to="/explorar" className="-ml-3 inline-flex h-9 items-center gap-2 px-3 text-[13px] font-bold text-fg-muted transition-fast hover:bg-surface-raised hover:text-fg">
          <ArrowLeftIcon width={16} height={16} />
          Explorar
        </Link>
      </div>

      {/* Manchete da área */}
      <header className="relative mx-10 mt-3 grid overflow-hidden bg-brand text-brand-fg shadow-bar lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" data-area-hero={area.id}>
        <AreaArt area={area.id} fit="xMaxYMid meet" className="pointer-events-none absolute inset-y-6 right-6 h-[calc(100%-3rem)] w-full opacity-30 lg:w-1/2 lg:opacity-90" />
        <div className="relative min-w-0 p-8 lg:p-10">
          <p className="font-data text-micro uppercase">
            Área {areaIndex(area)}
            {empty && <span className="ml-3 bg-canvas px-1.5 py-0.5 text-fg">Em breve</span>}
          </p>
          <p aria-hidden="true" className="font-display mt-4 text-[clamp(4.5rem,10vw,8.5rem)] leading-[0.8] tracking-[-0.05em]">
            {area.mark}
          </p>
          <h1 className="font-display mt-5 text-[clamp(1.75rem,3vw,2.75rem)] leading-[1.05] tracking-[-0.02em]">{area.name}</h1>
          <p className="mt-3 max-w-xl text-body">{area.description}</p>
          <dl className="mt-7 flex flex-wrap gap-x-8 gap-y-3">
            <HeroStat label="Cursos" value={courses.length} />
            <HeroStat label="Subáreas" value={subs.length} />
            <HeroStat label="Trilhas" value={trails.length} />
          </dl>
        </div>
        {covers.length > 0 && (
          <div className="relative hidden grid-cols-3 content-end gap-px self-end p-8 lg:grid" aria-hidden="true">
            {covers.map((c) => (
              <div key={c.driveId} className="border border-brand-fg/30 bg-canvas">
                <CourseCover course={c} />
              </div>
            ))}
          </div>
        )}
      </header>

      <div className="px-10">
        {k.error != null && (
          <Notice tone="danger" className="mt-6">
            Não foi possível ler o catálogo: {toAppError(k.error).message}
          </Notice>
        )}

        {empty && (
          <section className="mt-10 max-w-2xl" aria-label="Em breve">
            <p className="font-display text-section text-fg">Ainda não há cursos nesta área.</p>
            <p className="mt-2 text-sm text-fg-muted">
              Quando cursos desta área entrarem na biblioteca e forem classificados pela curadoria, eles aparecem aqui.
            </p>
          </section>
        )}

        {trails.length > 0 && (
          <section aria-labelledby="trilhas-area" className="mt-12">
            <SectionHead id="trilhas-area" title="Trilhas desta área" meta={plural(trails.length, "trilha", "trilhas")} />
            <ol className="mt-5 grid gap-5 lg:grid-cols-2 2xl:grid-cols-3" aria-label={`Trilhas de ${area.name}`}>
              {trails.map((t) => (
                <TrailCard key={t.slug} t={t} catalog={k} following={followed?.slug === t.slug} />
              ))}
            </ol>
          </section>
        )}

        {subs.map((s) => {
          const list = k.inSubarea(s.id);
          const off = unavailable.filter((u) => u.subarea === s.id);
          return (
            <section key={s.id} id={`sub-${s.id}`} aria-labelledby={`sub-h-${s.id}`} className="mt-12 scroll-mt-6" data-subarea={s.id}>
              <SectionHead
                id={`sub-h-${s.id}`}
                title={s.name}
                meta={plural(list.length, "curso", "cursos")}
                action={
                  <Link to={libraryFilterPath(area.id, s.id)} className="font-data text-micro uppercase text-fg-muted underline-offset-4 hover:text-fg hover:underline">
                    Ver na biblioteca
                  </Link>
                }
              />
              <p className="mt-2 text-sm text-fg-subtle">{s.description}</p>
              <CourseStrip courses={list} k={k} label={`Cursos de ${s.name}`} />
              {off.length > 0 && (
                <p className="mt-3 text-xs text-fg-subtle" data-unavailable-note="">
                  <span className="font-data mr-2 text-micro uppercase text-warning">Indisponível</span>
                  {off.map((u) => u.code).join(", ")}: conteúdo incompleto no Drive. {off.length === 1 ? "Volta a aparecer" : "Voltam a aparecer"} quando os vídeos forem repostos.
                </p>
              )}
            </section>
          );
        })}

        {related.length > 0 && (
          <section aria-labelledby="relacionados" className="mt-12">
            <SectionHead id="relacionados" title="Também relacionados" meta={plural(related.length, "curso", "cursos")} />
            <p className="mt-2 text-sm text-fg-subtle">Cursos de outras áreas que também tratam de temas desta.</p>
            <CourseStrip courses={related} k={k} label={`Também relacionados a ${area.name}`} />
          </section>
        )}
      </div>
    </div>
  );
}

function HeroStat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="font-data text-micro uppercase">{label}</dt>
      <dd className="font-display mt-1 text-[32px] leading-none tabular-nums">{value}</dd>
    </div>
  );
}

function SectionHead({ id, title, meta, action }: { id: string; title: string; meta?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border pb-3">
      <div className="flex items-baseline gap-4">
        <h2 id={id} className="font-display text-section text-fg">
          {title}
        </h2>
        {meta && <p className="font-data text-meta text-fg-subtle">{meta}</p>}
      </div>
      {action}
    </div>
  );
}

/** Faixa horizontal de cursos (rolagem lateral), com código, título, nível e progresso real. */
export function CourseStrip({ courses, k, label }: { courses: CourseCard[]; k: Knowledge; label: string }) {
  return (
    <ul className="-mx-1 mt-4 flex snap-x gap-4 overflow-x-auto px-1 pb-3" aria-label={label}>
      {courses.map((c) => {
        const meta = k.metaOf(c);
        const s = k.summary(c.driveId);
        const done = !!s && s.lessons > 0 && s.completed >= s.lessons;
        return (
          <li key={c.driveId} className="w-60 shrink-0 snap-start">
            <Link to={`/curso/${encodeURIComponent(c.driveId)}`} state={{ fromLibrary: true }} className="group block">
              <div className="relative">
                <CourseCover course={c} />
                {s && s.lessons > 0 && (
                  <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-border">
                    <span className="block h-full bg-accent" style={{ width: `${Math.round((s.completed / s.lessons) * 100)}%` }} />
                  </span>
                )}
              </div>
              <span className="font-data mt-3 block text-micro uppercase text-accent">{codeOf(c) ?? "Sem código"}</span>
              <span className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-fg group-hover:underline group-hover:underline-offset-4">{c.title}</span>
              <span className="mt-2 flex flex-wrap items-center gap-1.5">
                {meta?.level && <Tag>{LEVEL_LABEL[meta.level]}</Tag>}
                {done && <Tag tone="success">Concluído</Tag>}
                {c.durationMs > 0 && <span className="font-data text-meta tabular-nums text-fg-subtle">{formatDuration(c.durationMs)}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
