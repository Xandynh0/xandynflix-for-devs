import { Link } from "react-router";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { Notice, PageHeader, Tag } from "../../components/ui/Surface";
import { toAppError } from "../../lib/ipc";
import { CourseCover } from "../catalog/CourseCover";
import { DEFINITIVE_COVERS } from "../catalog/covers";
import { plural } from "../catalog/labels";
import { AREAS, areaIndex, type Area } from "../knowledge/areas";
import { stepsDone } from "../knowledge/model";
import { TRAILS, trailIndex } from "../knowledge/trails";
import { activeSubareas, splitAreas, useFollowedTrail, useKnowledge, type Knowledge } from "../knowledge/useKnowledge";
import { AreaArt } from "./AreaArt";

/**
 * Explorar: o mapa do acervo. Áreas com conteúdo viram cartazes (a primeira, maior, abre a página
 * como manchete); áreas vazias ficam numa linha discreta "Em breve". Abaixo, as trilhas por área.
 */
export function ExplorePage() {
  const k = useKnowledge();
  const { withContent, empty } = splitAreas(k);
  const [lead, ...rest] = withContent;
  return (
    <div className="px-10 pb-16 pt-10 animate-fade-up">
      <div className="mx-auto max-w-6xl">
        <PageHeader
          eyebrow="Explorar"
          title="Áreas de conhecimento"
          description="O acervo organizado por área e subárea. Escolha uma área para ver os cursos disponíveis e as trilhas que passam por ela."
        />

        {k.error != null && (
          <Notice tone="danger" className="mt-6">
            Não foi possível ler o catálogo: {toAppError(k.error).message}
          </Notice>
        )}

        {k.pending ? (
          <div className="mt-8 grid gap-5 lg:grid-cols-3" aria-hidden="true">
            <div className="skeleton h-80 lg:col-span-3" />
            <div className="skeleton h-72" />
            <div className="skeleton h-72" />
            <div className="skeleton h-72" />
          </div>
        ) : (
          <ol className="mt-8 grid gap-5 lg:grid-cols-3" aria-label="Áreas com cursos">
            {lead && <AreaPoster area={lead} k={k} lead />}
            {rest.map((a) => (
              <AreaPoster key={a.id} area={a} k={k} />
            ))}
          </ol>
        )}

        {empty.length > 0 && (
          <section aria-labelledby="em-breve" className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-border py-3">
            <h2 id="em-breve" className="font-data text-micro uppercase text-fg-subtle">
              Em breve
            </h2>
            <ul className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Áreas ainda sem cursos">
              {empty.map((a) => (
                <li key={a.id}>
                  <Link to={`/areas/${a.id}`} className="text-sm text-fg-muted underline-offset-4 transition-fast hover:text-fg hover:underline">
                    {a.name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <TrailsByArea k={k} />
      </div>
    </div>
  );
}

/**
 * Capas usadas no cartaz: as primeiras de cada subárea ativa (variedade), até `n`. Enquanto não
 * houver capas definitivas (todas iguais à provisória), o mosaico não aparece.
 */
export function areaCovers(k: Knowledge, area: Area, n: number) {
  if (DEFINITIVE_COVERS.size === 0) return [];
  const subs = activeSubareas(k, area.id).map((s) => k.inSubarea(s.id));
  const out = [];
  for (let i = 0; out.length < n && subs.some((s) => s[i]); i++) for (const s of subs) if (s[i] && out.length < n) out.push(s[i]);
  return out;
}

function AreaPoster({ area, k, lead = false }: { area: Area; k: Knowledge; lead?: boolean }) {
  const courses = k.inArea(area.id).length;
  const subs = activeSubareas(k, area.id);
  const trails = TRAILS.filter((t) => t.area === area.id).length;
  const covers = areaCovers(k, area, lead ? 4 : 3);
  return (
    <li className={lead ? "lg:col-span-3" : ""} data-area={area.id}>
      <Link
        to={`/areas/${area.id}`}
        aria-label={`Área ${areaIndex(area)}: ${area.name}, ${plural(courses, "curso", "cursos")}`}
        className={`group grid h-full border border-border bg-surface transition-base hover:border-border-strong hover:shadow-bar ${lead ? "md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]" : ""}`}
      >
        {/* campo de cor com a arte da área e a sigla */}
        <div className={`relative overflow-hidden bg-brand text-brand-fg ${lead ? "min-h-64" : "aspect-[16/8]"}`}>
          <AreaArt area={area.id} fit="xMaxYMin meet" className={`absolute right-0 top-0 opacity-90 ${lead ? "h-[72%] w-[92%]" : "h-[78%] w-[80%]"}`} />
          <span aria-hidden="true" className="font-display absolute left-5 top-4 text-[13px] tracking-[0.12em] text-brand-fg">
            {areaIndex(area)}
          </span>
          <span aria-hidden="true" className={`font-display absolute bottom-2 left-4 leading-[0.8] tracking-[-0.04em] text-brand-fg ${lead ? "text-[112px]" : "text-[72px]"}`}>
            {area.mark}
          </span>
        </div>
        <div className="flex min-w-0 flex-col">
          {lead && covers.length > 0 && (
            <div className="grid grid-cols-4 gap-px border-b border-border bg-border" aria-hidden="true">
              {covers.map((c) => (
                <div key={c.driveId} className="bg-surface">
                  <CourseCover course={c} />
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-1 flex-col p-6">
            <h3 className={`font-display leading-tight text-fg ${lead ? "text-[30px]" : "text-[22px]"}`}>{area.name}</h3>
            <p className="mt-2 text-sm text-fg-muted">{area.description}</p>
            <p className="font-data mt-4 text-meta tabular-nums text-fg-muted">
              {[plural(courses, "curso", "cursos"), plural(subs.length, "subárea", "subáreas"), trails ? plural(trails, "trilha", "trilhas") : null].filter(Boolean).join(" · ")}
            </p>
            {subs.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-1.5" aria-label={`Subáreas de ${area.name}`}>
                {subs.slice(0, lead ? 12 : 4).map((s) => (
                  <li key={s.id}>
                    <Tag>{s.name}</Tag>
                  </li>
                ))}
                {!lead && subs.length > 4 && (
                  <li>
                    <Tag>+{subs.length - 4}</Tag>
                  </li>
                )}
              </ul>
            )}
            {!lead && covers.length > 0 && (
              <div className="mt-auto grid grid-cols-3 gap-px bg-border pt-px" aria-hidden="true">
                {covers.map((c) => (
                  <div key={c.driveId} className="bg-surface">
                    <CourseCover course={c} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Link>
    </li>
  );
}

/** Trilhas agrupadas por área, em linhas compactas (o detalhe fica na página Trilhas). */
function TrailsByArea({ k }: { k: Knowledge }) {
  const followed = useFollowedTrail().trail;
  const groups = AREAS.map((a) => ({ area: a, trails: TRAILS.filter((t) => t.area === a.id) })).filter((g) => g.trails.length);
  return (
    <section aria-labelledby="trilhas-explorar" className="mt-14">
      <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
        <h2 id="trilhas-explorar" className="font-display text-section text-fg">
          Trilhas
        </h2>
        <Link to="/trilhas" className="font-data text-micro uppercase text-fg-muted underline-offset-4 hover:text-fg hover:underline">
          Ver todas as trilhas
        </Link>
      </div>
      <div className="mt-6 grid gap-8 lg:grid-cols-2">
        {groups.map(({ area, trails }) => (
          <div key={area.id}>
            <h3 className="font-data text-micro uppercase text-fg-subtle">
              {area.name} · {trails.length}
            </h3>
            <ol className="mt-2" aria-label={`Trilhas de ${area.name}`}>
              {trails.map((t) => {
                const done = stepsDone(t, k.state);
                return (
                  <li key={t.slug} className="border-b border-border">
                    <Link to={`/trilhas/${t.slug}`} className="group grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-4 py-3">
                      <span aria-hidden="true" className="font-display text-[22px] tabular-nums text-accent">
                        {trailIndex(t)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-bold text-fg group-hover:underline group-hover:underline-offset-4">{t.name}</span>
                        <ProgressBar
                          className="mt-2"
                          size="xs"
                          value={done / t.steps.length}
                          label={`Progresso da trilha ${t.name}`}
                          valueText={`${done} de ${t.steps.length} etapas concluídas`}
                        />
                      </span>
                      <span className="flex items-center gap-2">
                        {followed?.slug === t.slug && <Tag tone="accent">Seguindo</Tag>}
                        <span className="font-data text-meta tabular-nums text-fg-subtle">
                          {done}/{t.steps.length}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}
