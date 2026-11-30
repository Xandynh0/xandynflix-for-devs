import { Link } from "react-router";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { Tag } from "../../components/ui/Surface";
import { days, goalState, minutes, minutesLeft } from "./gamification";
import { useStudy } from "./useProgress";

/**
 * Meta de hoje na barra lateral (Etapa 6.4): minutos do dia / 60, sequência e nível.
 * "Em risco" quando há sequência e a meta de hoje ainda falta. O bloco inteiro leva à página
 * Progresso. Sem dados (carregando ou erro), não aparece — nada é inventado.
 */
export function StudyWidget() {
  const study = useStudy();
  const s = study.data;
  if (!s) return null;
  const state = goalState(s);
  const today = minutes(s.todayWatchedMs);
  const goal = minutes(s.goalMs);
  const status = state === "met" ? " Meta batida." : state === "at_risk" ? " Sequência em risco." : "";
  return (
    <Link
      to="/progresso"
      aria-label={`Meta de hoje: ${today} de ${goal} minutos.${status} Sequência de ${days(s.streak.current)}. Nível ${s.level}. Ver progresso`}
      className="group mx-4 mt-6 block border border-border bg-canvas px-3.5 py-3.5 transition-fast hover:border-border-strong"
      data-testid="study-widget"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="font-data whitespace-nowrap text-micro uppercase text-fg-subtle">Meta de hoje</span>
        {state === "met" && <Tag tone="success">Batida</Tag>}
        {state === "at_risk" && <Tag tone="warning">Em risco</Tag>}
      </span>
      <span className="font-display mt-2 block text-[18px] tabular-nums text-fg">
        {today}
        <span className="text-[13px] text-fg-muted"> / {goal} min</span>
      </span>
      <ProgressBar size="xs" className="mt-2" value={s.goalMs ? s.todayWatchedMs / s.goalMs : 0} label="Meta de hoje" valueText={`${today} de ${goal} minutos`} />
      <span className="mt-3 grid grid-cols-2 gap-2">
        <span className="min-w-0">
          <span className="font-data block text-micro uppercase text-fg-subtle">Sequência</span>
          <span className="font-data mt-0.5 block text-meta tabular-nums text-fg">{days(s.streak.current)}</span>
        </span>
        <span className="min-w-0">
          <span className="font-data block text-micro uppercase text-fg-subtle">Nível</span>
          <span className="font-data mt-0.5 block text-meta tabular-nums text-fg">{s.level}</span>
        </span>
      </span>
      {state === "at_risk" && <span className="mt-1.5 block text-xs text-fg-muted">Faltam {minutesLeft(s)} min para manter a sequência.</span>}
    </Link>
  );
}
