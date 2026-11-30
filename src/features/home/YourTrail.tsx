import { Link } from "react-router";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { CourseCover } from "../catalog/CourseCover";
import { nextUp, stepsDone, trailComplete } from "../knowledge/model";
import { trailIndex } from "../knowledge/trails";
import { useFollowedTrail, useKnowledge } from "../knowledge/useKnowledge";
import { UNAVAILABLE_TEXT } from "../trails/parts";

/**
 * Faixa compacta "Sua trilha" (página inicial): só aparece com uma trilha SEGUIDA e ainda não
 * concluída. Nome, progresso real (etapas), o próximo curso — num grupo de ordem livre, as etapas
 * pendentes do grupo; em caminhos alternativos, o caminho já iniciado ou "Escolha um caminho".
 */
export function YourTrail() {
  const { trail } = useFollowedTrail();
  const k = useKnowledge();
  if (!trail || k.pending || trailComplete(trail, k.state)) return null;
  const steps = trail.steps.length;
  const done = stepsDone(trail, k.state);
  const next = nextUp(trail, k.state);
  const from = { fromTrail: { slug: trail.slug, name: trail.name } };

  return (
    <section aria-labelledby="sua-trilha" className="mx-10 mt-5 grid items-center gap-x-8 gap-y-4 border border-border bg-surface p-5 shadow-bar-start md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div className="min-w-0">
        <p className="font-data text-micro uppercase text-fg-subtle">
          <span id="sua-trilha">Sua trilha</span> · <span className="text-accent">{trailIndex(trail)}</span>
        </p>
        <Link to={`/trilhas/${trail.slug}`} className="font-display mt-1.5 block truncate text-[22px] leading-tight text-fg underline-offset-4 hover:underline">
          {trail.name}
        </Link>
        <ProgressBar className="mt-3" size="xs" value={done / steps} label={`Progresso da trilha ${trail.name}`} valueText={`${done} de ${steps} etapas concluídas`} />
        <p className="font-data mt-1.5 text-micro uppercase tabular-nums text-fg-subtle">
          {done} de {steps} etapas concluídas
        </p>
      </div>

      {next && (
        <div className="min-w-0">
          <p className="font-data text-micro uppercase text-fg-subtle">
            {next.choose ? "Escolha um caminho" : next.codes.length > 1 ? "Próximo · em qualquer ordem" : "Próximo curso"}
          </p>
          <ul className="mt-2 flex flex-wrap gap-3">
            {next.codes.map((code) => {
              const c = k.course(code);
              return (
                <li key={code} className="min-w-0 max-w-full flex-1 basis-56">
                  {c ? (
                    <Link to={`/curso/${encodeURIComponent(c.driveId)}`} state={from} className="group flex items-center gap-3" aria-label={`Continuar: ${code}, ${c.title}`}>
                      <span className="relative w-24 shrink-0">
                        <CourseCover course={c} />
                      </span>
                      <span className="min-w-0">
                        <span className="font-data block text-micro uppercase text-accent">{code}</span>
                        <span className="line-clamp-2 text-sm font-semibold leading-snug text-fg group-hover:underline group-hover:underline-offset-4">{c.title}</span>
                      </span>
                    </Link>
                  ) : (
                    <span className="text-sm text-fg-muted">
                      <span className="font-data text-fg">{code}</span> · {k.state(code) === "indisponivel" ? UNAVAILABLE_TEXT : "fora do catálogo atual"}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
