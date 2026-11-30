import { Link } from "react-router";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { Tag } from "../../components/ui/Surface";
import { nextUp, requiredEntries, stepsDone, trailComplete, type Trail } from "../knowledge/model";
import { TRAILS, trailIndex } from "../knowledge/trails";
import { useFollowedTrail, useKnowledge, type Knowledge } from "../knowledge/useKnowledge";

/** Trilha em andamento: algum curso obrigatório iniciado ou concluído, e a trilha ainda não concluída. */
export const inProgress = (t: Trail, k: Knowledge) =>
  !trailComplete(t, k.state) && requiredEntries(t).some((e) => ["em_andamento", "concluido"].includes(k.state(e.code)));

/**
 * "Trilhas em andamento" (Progresso), com o progresso REAL: a trilha seguida primeiro (mesmo sem
 * curso iniciado), depois as demais com algum curso obrigatório iniciado. Concluídas ficam de fora.
 */
export function TrailsInProgress() {
  const k = useKnowledge();
  const followed = useFollowedTrail().trail;
  if (k.pending) return null;
  const list = TRAILS.filter((t) => (t === followed && !trailComplete(t, k.state)) || inProgress(t, k)).sort((a, b) => Number(b === followed) - Number(a === followed));
  return (
    <section aria-labelledby="trilhas-andamento" className="mt-10">
      <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
        <h2 id="trilhas-andamento" className="font-display text-section text-fg">
          Trilhas em andamento
        </h2>
        <Link to="/trilhas" className="font-data text-micro uppercase text-fg-muted underline-offset-4 hover:text-fg hover:underline">
          Ver trilhas
        </Link>
      </div>
      {list.length === 0 ? (
        <p className="mt-4 text-sm text-fg-muted">Nenhuma trilha em andamento. Siga uma trilha ou comece um curso que faça parte de uma.</p>
      ) : (
        <ul className="mt-2" aria-label="Trilhas em andamento">
          {list.map((t) => {
            const steps = t.steps.length;
            const done = stepsDone(t, k.state);
            const next = nextUp(t, k.state);
            return (
              <li key={t.slug} className="border-b border-border">
                <Link to={`/trilhas/${t.slug}`} className="group grid items-center gap-x-6 gap-y-2 py-4 md:grid-cols-[48px_minmax(0,1fr)_minmax(0,0.8fr)]">
                  <span aria-hidden="true" className="font-display text-[28px] leading-none tabular-nums text-accent">
                    {trailIndex(t)}
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-fg group-hover:underline group-hover:underline-offset-4">{t.name}</span>
                      {t === followed && <Tag tone="accent">Seguindo</Tag>}
                    </span>
                    <ProgressBar className="mt-2" size="xs" value={done / steps} label={`Progresso da trilha ${t.name}`} valueText={`${done} de ${steps} etapas concluídas`} />
                    <span className="font-data mt-1.5 block text-micro uppercase tabular-nums text-fg-subtle">
                      {done} de {steps} etapas concluídas
                    </span>
                  </span>
                  {next && (
                    <span className="min-w-0 text-sm text-fg-muted">
                      <span className="font-data mr-2 text-micro uppercase text-fg-subtle">{next.choose ? "Escolha um caminho" : "Próximo"}</span>
                      {next.codes
                        .map((code) => {
                          const c = k.course(code);
                          return c ? `${code} · ${c.title}` : code;
                        })
                        .join(next.choose ? " ou " : " · ")}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
