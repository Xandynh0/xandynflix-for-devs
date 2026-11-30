import type { ReactNode } from "react";
import { CheckIcon } from "../../components/ui/icons";
import { ProgressBar } from "../../components/ui/ProgressBar";
import { ErrorState, Skeleton } from "../../components/ui/states";
import { PageHeader, Tag } from "../../components/ui/Surface";
import { formatDuration, formatNumber } from "../../lib/format";
import { toAppError, type AchievementState, type DayStat, type StudyStats } from "../../lib/ipc";
import { achievementInfo, days, goalState, levelProgress, minutes, minutesLeft, shortDay, type AchievementInfo } from "./gamification";
import { TrailsInProgress } from "../trails/TrailsInProgress";
import { useStudy } from "./useProgress";

/**
 * Página Progresso (Etapa 6.4): meta de hoje, sequência, nível/XP, últimos 14 dias e conquistas.
 * Tudo calculado no backend; a página só apresenta.
 */
export function ProgressPage() {
  const study = useStudy();
  return (
    <div className="px-10 pb-16 pt-10 animate-fade-up">
      <div className="mx-auto max-w-6xl">
        <PageHeader
          eyebrow="Estudo"
          title="Progresso"
          description="Meta de 1 hora de aula por dia. O dia vira às 04:00. Só conta o tempo com o vídeo tocando de verdade."
        />
        {study.isPending && (
          <div aria-hidden="true" className="mt-8 grid gap-4 md:grid-cols-3">
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        )}
        {study.error && (
          <ErrorState
            className="mt-8"
            title="Não foi possível ler o progresso."
            message={toAppError(study.error).message}
            onRetry={() => study.refetch()}
            retrying={study.isFetching}
          />
        )}
        {study.data && <Content s={study.data} />}
      </div>
    </div>
  );
}

function Content({ s }: { s: StudyStats }) {
  const state = goalState(s);
  const today = minutes(s.todayWatchedMs);
  const goal = minutes(s.goalMs);
  const toNext = Math.max(0, s.nextLevelXp - s.xp);
  return (
    <>
      <section aria-label="Resumo" className="mt-8 grid gap-4 md:grid-cols-3">
        <Card title="Meta de hoje">
          <p className="font-display whitespace-nowrap text-[clamp(1.75rem,3.2vw,3rem)] leading-none tabular-nums text-fg">
            {today}
            <span className="text-[clamp(1rem,1.6vw,1.375rem)] text-fg-muted"> / {goal} min</span>
          </p>
          <ProgressBar className="mt-3" value={s.goalMs ? s.todayWatchedMs / s.goalMs : 0} label="Meta de hoje" valueText={`${today} de ${goal} minutos`} />
          <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-fg-muted">
            {state === "met" ? (
              <>
                <Tag tone="success">Batida</Tag>
                <span>Meta de hoje cumprida.</span>
              </>
            ) : (
              <>
                {state === "at_risk" && <Tag tone="warning">Em risco</Tag>}
                <span>
                  Faltam {minutesLeft(s)} min {state === "at_risk" ? "para manter a sequência." : "para a meta."}
                </span>
              </>
            )}
          </p>
        </Card>
        <Card title="Sequência">
          <p className="font-display whitespace-nowrap text-[clamp(1.75rem,3.2vw,3rem)] leading-none tabular-nums text-fg">{days(s.streak.current)}</p>
          <p className="mt-3 text-sm text-fg-muted">
            Melhor sequência: <span className="font-bold text-fg">{days(s.streak.best)}</span>
          </p>
          <p className="mt-1 text-xs text-fg-subtle">Um dia abaixo da meta zera a sequência quando o dia termina.</p>
        </Card>
        <Card title="Nível">
          <p className="font-display whitespace-nowrap text-[clamp(1.75rem,3.2vw,3rem)] leading-none tabular-nums text-fg">{s.level}</p>
          <ProgressBar
            className="mt-3"
            value={levelProgress(s)}
            label={`Progresso para o nível ${s.level + 1}`}
            valueText={`${formatNumber(s.xp - s.levelXp)} de ${formatNumber(s.nextLevelXp - s.levelXp)} XP`}
          />
          <p className="font-data mt-3 text-meta tabular-nums text-fg-muted">
            {formatNumber(s.xp)} XP · faltam {formatNumber(toNext)} para o nível {s.level + 1}
          </p>
          <p className="mt-1 text-xs text-fg-subtle">Total estudado: {formatDuration(s.totalWatchedMs)}</p>
        </Card>
      </section>

      <TrailsInProgress />
      <RecentDays list={s.recentDays} goalMs={s.goalMs} today={s.today} />
      <Achievements list={s.achievements} />
    </>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border border-border bg-surface p-6">
      <h2 className="font-data mb-3 text-micro uppercase text-fg-subtle">{title}</h2>
      {children}
    </div>
  );
}

/**
 * Últimos 14 dias: uma barra por dia (minutos), com a linha da meta. Amarelo = meta batida
 * (o texto de cada dia também diz, para não depender só da cor). Série única: sem legenda.
 */
function RecentDays({ list, goalMs, today }: { list: DayStat[]; goalMs: number; today: string }) {
  const max = Math.max(goalMs * 1.25, ...list.map((d) => d.watchedMs));
  const goalPct = (goalMs / max) * 100;
  const met = list.filter((d) => d.goalMet).length;
  return (
    <section aria-labelledby="recent-title" className="mt-10">
      <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
        <h2 id="recent-title" className="font-display text-section text-fg">
          Últimos 14 dias
        </h2>
        <p className="font-data flex flex-wrap items-center gap-x-4 gap-y-1 text-meta tabular-nums text-fg-muted">
          <span className="flex items-center gap-2" aria-hidden="true">
            <span className="inline-block w-5 border-t border-dashed border-border-strong" />
            meta {minutes(goalMs)} min
          </span>
          <span>{met} de 14 com a meta batida</span>
        </p>
      </div>
      <div className="relative mt-6 h-40">
        <span aria-hidden="true" className="absolute inset-x-0 border-t border-dashed border-border-strong" style={{ bottom: `${goalPct}%` }} />
        <ol className="relative flex h-full items-end gap-1.5" aria-label="Minutos assistidos por dia">
          {list.map((d) => {
            const m = minutes(d.watchedMs);
            const label = `${shortDay(d.day)}${d.day === today ? " (hoje)" : ""}: ${m} min${d.goalMet ? ", meta batida" : ""}`;
            return (
              <li key={d.day} aria-label={label} title={label} className="flex h-full min-w-0 flex-1 items-end">
                <span
                  aria-hidden="true"
                  className={`block w-full ${d.goalMet ? "bg-accent" : "bg-border-strong"}`}
                  style={{ height: `${d.watchedMs > 0 ? Math.max(2, (d.watchedMs / max) * 100) : 0}%` }}
                />
              </li>
            );
          })}
        </ol>
      </div>
      <ol aria-hidden="true" className="font-data mt-2 flex gap-1.5 border-t border-border pt-2 text-micro tabular-nums text-fg-subtle">
        {list.map((d) => (
          <li key={d.day} className={`min-w-0 flex-1 text-center ${d.day === today ? "font-bold text-fg" : ""}`}>
            {d.day.slice(8, 10)}
          </li>
        ))}
      </ol>
    </section>
  );
}

const GROUPS: AchievementInfo["group"][] = ["Marcos", "Sequência", "Horas", "Categorias"];

function Achievements({ list }: { list: AchievementState[] }) {
  const unlocked = list.filter((a) => a.unlockedAtMs != null).length;
  const items = list.map((a) => ({ a, info: achievementInfo(a.id) }));
  return (
    <section aria-labelledby="ach-title" className="mt-12">
      <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
        <h2 id="ach-title" className="font-display text-section text-fg">
          Conquistas
        </h2>
        <p className="font-data text-meta tabular-nums text-fg-muted">
          {unlocked} de {list.length} desbloqueadas
        </p>
      </div>
      {GROUPS.map((g) => {
        const group = items.filter((x) => x.info.group === g);
        if (!group.length) return null;
        return (
          <div key={g} className="mt-6">
            <h3 className="font-data text-micro uppercase text-fg-subtle">{g}</h3>
            <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
              {group.map(({ a, info }) => {
                const on = a.unlockedAtMs != null;
                const when = on && a.day ? `Desbloqueada em ${shortDay(a.day)}` : on ? "Desbloqueada" : "Bloqueada";
                return (
                  <li
                    key={a.id}
                    data-achievement={a.id}
                    data-unlocked={on || undefined}
                    className={`flex items-start gap-3 border p-4 ${on ? "border-border-strong bg-surface shadow-bar-start" : "border-border bg-canvas"}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 grid size-6 shrink-0 place-items-center ${on ? "bg-accent text-accent-fg" : "border border-border text-fg-subtle"}`}
                    >
                      {on && <CheckIcon width={14} height={14} />}
                    </span>
                    <span className="min-w-0">
                      <span className={`block text-sm font-bold ${on ? "text-fg" : "text-fg-muted"}`}>{info.title}</span>
                      {info.description && <span className="mt-1 block text-xs text-fg-subtle">{info.description}</span>}
                      <span className="font-data mt-2 block text-micro uppercase text-fg-subtle">{when}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
