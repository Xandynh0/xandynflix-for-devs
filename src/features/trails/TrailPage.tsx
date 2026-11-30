import { Fragment } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeftIcon } from "../../components/ui/icons";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { Notice, Tag } from "../../components/ui/Surface";
import { toAppError } from "../../lib/ipc";
import { plural } from "../catalog/labels";
import { areaById } from "../knowledge/areas";
import { STATUS_LABEL, stepBlocks, stepDone, stepsDone, type Step, type Trail, type TrailWarning } from "../knowledge/model";
import { trailBySlug } from "../knowledge/trails";
import { useKnowledge, type TrailCatalog } from "../knowledge/useKnowledge";
import { FollowButton } from "./FollowButton";
import { TrailCourse, TrailNotice, trailIndex } from "./parts";

const isAt = (w: TrailWarning, step: number, position: "before" | "in") => "step" in w.at && w.at.step === step && (w.at.position ?? "in") === position;

/** Uma trilha: cabeçalho, avisos de cobertura, percurso em etapas (com caminhos alternativos e ordem livre) e complementares. */
export function TrailPage() {
  const { slug } = useParams();
  const trail = trailBySlug(slug);
  const catalog = useKnowledge();

  if (!trail) {
    return (
      <div className="px-10 pt-10">
        <Notice tone="info">Trilha não encontrada.</Notice>
        <Link to="/trilhas" className="mt-4 inline-block text-sm font-bold underline underline-offset-4">
          Ver todas as trilhas
        </Link>
      </div>
    );
  }
  return <TrailView t={trail} catalog={catalog} />;
}

function TrailView({ t, catalog }: { t: Trail; catalog: TrailCatalog }) {
  const steps = t.steps.length;
  const done = stepsDone(t, catalog.state);
  const summary = t.warnings.filter((w) => "summary" in w.at);
  const area = areaById(t.area);
  const blocks = stepBlocks(t);
  return (
    <div className="px-10 pb-20 pt-6 animate-fade-up">
      <div className="mx-auto max-w-5xl">
        <Link
          to="/trilhas"
          className="-ml-3 inline-flex h-9 items-center gap-2 px-3 text-[13px] font-bold text-fg-muted transition-fast hover:bg-surface-raised hover:text-fg"
        >
          <ArrowLeftIcon width={16} height={16} />
          Todas as trilhas
        </Link>

        <header className="mt-4 border border-border bg-surface shadow-bar">
          <div className="grid gap-8 p-8 md:grid-cols-[minmax(0,1fr)_240px]">
            <div className="min-w-0">
              <p className="font-data flex flex-wrap items-center gap-x-2 text-micro uppercase text-fg-subtle">
                <span>
                  Trilha <span className="text-accent">{trailIndex(t)}</span>
                </span>
                {area && (
                  <>
                    <span aria-hidden="true">·</span>
                    <Link to={`/areas/${area.id}`} className="underline-offset-4 hover:text-fg hover:underline">
                      {area.name}
                    </Link>
                  </>
                )}
              </p>
              <h1 className="font-display mt-3 text-[clamp(1.75rem,3vw,2.75rem)] leading-[1.05] tracking-[-0.02em] text-fg">{t.name}</h1>
              <p className="mt-4 max-w-2xl text-body text-fg-muted">{t.objective}</p>
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <Tag tone="warning">{STATUS_LABEL[t.status]}</Tag>
                <Tag>{plural(steps, "etapa obrigatória", "etapas obrigatórias")}</Tag>
                <Tag>{plural(t.complements.length, "complementar", "complementares")}</Tag>
              </div>
              {t.entry && (
                <p className="mt-5 text-sm text-fg-muted">
                  <span className="font-data mr-2 text-micro uppercase text-fg-subtle">Entrada esperada</span>
                  {t.entry}
                </p>
              )}
              <p className="mt-2 text-sm text-fg-muted">
                <span className="font-data mr-2 text-micro uppercase text-fg-subtle">Para concluir</span>
                {t.completion}
              </p>
            </div>
            <div className="flex flex-col justify-between gap-6">
              <FollowButton trail={t} />
              <div>
                <p className="font-display text-[44px] leading-none tabular-nums text-fg">
                  {done}
                  <span className="text-section text-fg-muted">/{steps}</span>
                </p>
                <p className="font-data mt-1 text-micro uppercase text-fg-subtle">etapas concluídas</p>
                <ProgressBar className="mt-3" value={steps ? done / steps : 0} label={`Progresso da trilha ${t.name}`} valueText={`${done} de ${steps} etapas concluídas`} />
              </div>
            </div>
          </div>
        </header>

        {catalog.error != null && (
          <Notice tone="danger" className="mt-4">
            Não foi possível ler o catálogo: {toAppError(catalog.error).message} Os cursos aparecem só pelo código.
          </Notice>
        )}

        {summary.length > 0 && (
          <section aria-label="Cobertura da trilha" className="mt-6 space-y-2">
            {summary.map((w, i) => (
              <TrailNotice key={i} w={w} />
            ))}
          </section>
        )}

        <section aria-labelledby="percurso" className="mt-12">
          <h2 id="percurso" className="font-display border-b border-border pb-3 text-section text-fg">
            Percurso
          </h2>
          <ol className="mt-2">
            {blocks.map((b, bi) => {
              const last = bi === blocks.length - 1;
              if (b.group) {
                return (
                  <li key={b.group} className="relative pt-8" data-free-order={b.group} aria-label={`Etapas ${b.steps.map((i) => i + 1).join(" e ")}, em qualquer ordem`}>
                    {!last && <span aria-hidden="true" className="absolute bottom-0 left-[31px] top-[84px] w-px bg-border-strong" />}
                    <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-5">
                      <div className="font-display text-[34px] leading-none tabular-nums text-fg-subtle">
                        {String(b.steps[0] + 1).padStart(2, "0")}
                        <span className="block text-[15px] leading-tight text-fg-subtle">–{String(b.steps[b.steps.length - 1] + 1).padStart(2, "0")}</span>
                      </div>
                      <div className="min-w-0 border-l-[3px] border-accent pl-4">
                        <p className="font-data text-micro uppercase text-accent">Em qualquer ordem</p>
                        <p className="mt-1 text-sm text-fg-muted">
                          Cada etapa conta sozinha e nenhuma depende da outra. Todas vêm depois da etapa {b.steps[0]}
                          {b.steps[b.steps.length - 1] + 1 < t.steps.length ? `; a etapa ${b.steps[b.steps.length - 1] + 2} vem depois do grupo inteiro.` : "."}
                        </p>
                        <div className="mt-4 grid gap-5 xl:grid-cols-2">
                          {b.steps.map((i) => (
                            <StepBody key={i} t={t} s={t.steps[i]} i={i} catalog={catalog} numbered />
                          ))}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              }
              const i = b.steps[0];
              return (
                <li key={i} className="relative grid grid-cols-[64px_minmax(0,1fr)] gap-x-5 pt-8" data-step={i + 1} aria-label={`Etapa ${i + 1}: ${t.steps[i].label}`}>
                  {!last && <span aria-hidden="true" className="absolute bottom-0 left-[31px] top-[84px] w-px bg-border-strong" />}
                  <div className="font-display text-[34px] leading-none tabular-nums text-fg-subtle">{String(i + 1).padStart(2, "0")}</div>
                  <StepBody t={t} s={t.steps[i]} i={i} catalog={catalog} />
                </li>
              );
            })}
          </ol>
        </section>

        <section aria-labelledby="complementares" className="mt-16">
          <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
            <h2 id="complementares" className="font-display text-section text-fg">
              Complementares
            </h2>
            <p className="font-data text-meta text-fg-subtle">Não contam para concluir a trilha</p>
          </div>
          <ul className="mt-5 grid gap-3 lg:grid-cols-2">
            {t.complements.map((e, i) => {
              const ws = t.warnings.filter((w) => "complement" in w.at && w.at.complement === e.code);
              return (
                <li key={`${e.code}-${i}`} className="space-y-2">
                  <TrailCourse entry={e} role="Complementar" catalog={catalog} trail={t} when={e.when} compact />
                  {ws.map((w, k) => (
                    <TrailNotice key={k} w={w} />
                  ))}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** Conteúdo de uma etapa: avisos, título, caminho único ou caminhos alternativos. */
function StepBody({ t, s, i, catalog, numbered = false }: { t: Trail; s: Step; i: number; catalog: TrailCatalog; numbered?: boolean }) {
  const before = t.warnings.filter((w) => isAt(w, i, "before"));
  const inside = t.warnings.filter((w) => isAt(w, i, "in"));
  const choice = s.paths.length > 1;
  const done = stepDone(s, catalog.state);
  return (
    <div className="min-w-0" data-step={numbered ? i + 1 : undefined} aria-label={numbered ? `Etapa ${i + 1}: ${s.label}` : undefined} role={numbered ? "group" : undefined}>
      {before.map((w, k) => (
        <TrailNotice key={k} w={w} className="mb-4" />
      ))}
      <h3 className="flex flex-wrap items-baseline gap-3">
        {numbered && <span className="font-data text-micro uppercase text-fg-subtle">Etapa {String(i + 1).padStart(2, "0")}</span>}
        <span className="text-[18px] font-bold text-fg">{s.label}</span>
        {choice && <span className="font-data text-micro uppercase text-accent">Escolha um caminho</span>}
        {done && <Tag tone="success">Etapa concluída</Tag>}
      </h3>
      {choice ? (
        <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          {s.paths.map((p, k) => (
            <Fragment key={k}>
              {k > 0 && (
                <div className="font-data grid place-items-center text-micro uppercase text-fg-subtle" aria-hidden="true">
                  ou
                </div>
              )}
              <section aria-label={p.label} className="border-t-2 border-border-strong pt-3">
                <p className="font-data mb-3 text-micro uppercase text-fg-muted">
                  {p.label} · {plural(p.courses.length, "curso", "cursos")}
                </p>
                <div className="space-y-3">
                  {p.courses.map((e) => (
                    <TrailCourse key={e.code} entry={e} role="Obrigatório" catalog={catalog} trail={t} compact />
                  ))}
                </div>
              </section>
            </Fragment>
          ))}
          <p className="text-xs text-fg-subtle xl:col-span-3">Concluir um dos caminhos basta para avançar.</p>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {s.paths[0].courses.map((e) => (
            <TrailCourse key={e.code} entry={e} role="Obrigatório" catalog={catalog} trail={t} compact={numbered} />
          ))}
        </div>
      )}
      {inside.map((w, k) => (
        <TrailNotice key={k} w={w} className="mt-3" />
      ))}
    </div>
  );
}
