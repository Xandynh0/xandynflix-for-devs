import { Link } from "react-router";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { Tag } from "../../components/ui/Surface";
import { CourseCover } from "../catalog/CourseCover";
import { plural } from "../catalog/labels";
import { requiredEntries, STATUS_LABEL, stepsDone, type Trail } from "../knowledge/model";
import { trailIndex } from "../knowledge/trails";
import type { TrailCatalog } from "../knowledge/useKnowledge";

/** Quadros na faixa de capas de cada cartão. */
const STRIP = 5;

/**
 * Cartão-pôster de trilha: índice grande, nome, objetivo, status de cobertura, uma faixa com as
 * capas das etapas obrigatórias e o progresso REAL (etapas concluídas).
 */
export function TrailCard({ t, catalog, following = false }: { t: Trail; catalog: TrailCatalog; following?: boolean }) {
  const steps = t.steps.length;
  const done = stepsDone(t, catalog.state);
  // faixa de capas: os primeiros cursos obrigatórios, na ordem do percurso
  const strip = requiredEntries(t).slice(0, STRIP);
  return (
    <li>
      <Link
        to={`/trilhas/${t.slug}`}
        className="group flex h-full flex-col border border-border bg-surface transition-base hover:border-border-strong hover:shadow-bar"
        aria-label={`Trilha ${trailIndex(t)}: ${t.name}${following ? " (seguindo)" : ""}`}
      >
        <div className="flex items-start gap-5 p-6 pb-5">
          <span aria-hidden="true" className="font-display text-[56px] leading-[0.85] tabular-nums text-accent">
            {trailIndex(t)}
          </span>
          <div className="min-w-0">
            <h3 className="font-display text-[22px] leading-tight text-fg">{t.name}</h3>
            <p className="mt-2 text-sm text-fg-muted">{t.objective}</p>
          </div>
        </div>
        <div className="grid grid-cols-5 gap-px border-y border-border bg-border" aria-hidden="true">
          {strip.map((e) => {
            const c = catalog.course(e.code);
            return (
              <div key={e.code} className="relative bg-surface">
                {c ? <CourseCover course={c} /> : <span data-cover-fallback="" className="block aspect-video bg-surface-raised" />}
                <span className="font-data absolute bottom-1 left-1.5 bg-scrim px-1 text-micro text-fg">{e.code}</span>
              </div>
            );
          })}
          {/* trilha curta: completa a faixa com quadros vazios no tom do fundo */}
          {Array.from({ length: STRIP - strip.length }, (_, i) => (
            <div key={`vazio-${i}`} className="aspect-video bg-canvas" />
          ))}
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 p-6 pt-5">
          <Tag tone="warning">{STATUS_LABEL[t.status]}</Tag>
          {following && <Tag tone="accent">Seguindo</Tag>}
          <span className="font-data text-meta tabular-nums text-fg-muted">
            {plural(steps, "etapa obrigatória", "etapas obrigatórias")} · {plural(t.complements.length, "complementar", "complementares")}
          </span>
          <div className="w-full">
            <ProgressBar size="xs" value={steps ? done / steps : 0} label={`Progresso da trilha ${t.name}`} valueText={`${done} de ${steps} etapas concluídas`} />
            <p className="font-data mt-1.5 text-micro uppercase tabular-nums text-fg-subtle">
              {done} de {steps} etapas concluídas
            </p>
          </div>
        </div>
      </Link>
    </li>
  );
}
