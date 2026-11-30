// Textos e leitura da gamificação (Etapa 6.4). Os números (minutos, sequência, XP, nível,
// conquistas) vêm prontos do backend; aqui só viram texto em português.
import type { GameEvent, PulseOutcome, StudyStats } from "../../lib/ipc";

export const CATEGORY_LABEL: Record<string, string> = {
  programacao: "Programação",
  "inteligencia-artificial": "Inteligência Artificial",
  ciberseguranca: "Cibersegurança",
  "banco-de-dados": "Banco de Dados",
  devops: "DevOps",
  "desenvolvimento-web": "Desenvolvimento Web",
  ferramentas: "Ferramentas",
  design: "Design",
  mobile: "Mobile",
};

export type AchievementInfo = { title: string; description: string; group: "Marcos" | "Sequência" | "Horas" | "Categorias" };

/** Nome e descrição de uma conquista pelo id do backend (ids desconhecidos não quebram a tela). */
export function achievementInfo(id: string): AchievementInfo {
  if (id === "first_lesson") return { title: "Primeira aula", description: "Conclua sua primeira aula.", group: "Marcos" };
  if (id === "first_course") return { title: "Primeiro curso", description: "Conclua um curso inteiro.", group: "Marcos" };
  let m = /^streak_(\d+)$/.exec(id);
  if (m) return { title: `Sequência de ${m[1]} dias`, description: `Bata a meta diária ${m[1]} dias seguidos.`, group: "Sequência" };
  m = /^hours_(\d+)$/.exec(id);
  if (m) return { title: `${m[1]} horas de estudo`, description: `Some ${m[1]} horas assistindo aulas.`, group: "Horas" };
  m = /^first_module:(.+)$/.exec(id);
  if (m) {
    const cat = CATEGORY_LABEL[m[1]] ?? m[1];
    return { title: `Primeiro módulo · ${cat}`, description: `Conclua um módulo de um curso de ${cat}.`, group: "Categorias" };
  }
  return { title: id, description: "", group: "Marcos" };
}

export const minutes = (ms: number) => Math.floor(Math.max(0, ms) / 60_000);

export type GoalState = "met" | "at_risk" | "open";

/** Estado do dia: meta batida; sequência em risco (há sequência e a meta de hoje falta); aberto. */
export function goalState(s: StudyStats): GoalState {
  if (s.goalMet) return "met";
  return s.streak.current > 0 ? "at_risk" : "open";
}

export const minutesLeft = (s: StudyStats) => Math.max(0, Math.ceil((s.goalMs - s.todayWatchedMs) / 60_000));

export const days = (n: number) => `${n.toLocaleString("pt-BR")} ${n === 1 ? "dia" : "dias"}`;

/** "2026-11-25" → "25/11". */
export const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** Fração do nível atual já percorrida (0..1). */
export const levelProgress = (s: StudyStats) => (s.nextLevelXp > s.levelXp ? (s.xp - s.levelXp) / (s.nextLevelXp - s.levelXp) : 1);

/** Avisos curtos para o que um pulso desbloqueou (o XP vem do próprio evento de XP do backend). */
export function eventMessages(out: PulseOutcome): string[] {
  const xp = (kind: string) => out.events.find((e): e is Extract<GameEvent, { type: "xp" }> => e.type === "xp" && e.kind === kind)?.amount;
  const plus = (n: number | undefined) => (n ? ` · +${n} XP` : "");
  const msgs: string[] = [];
  for (const e of out.events) {
    if (e.type === "lesson_completed") msgs.push(`Aula concluída${plus(xp("lesson"))}`);
    else if (e.type === "module_completed") msgs.push(`Módulo concluído${plus(xp("module"))}`);
    else if (e.type === "course_completed") msgs.push(`Curso concluído${plus(xp("course"))}`);
    else if (e.type === "daily_goal_met") msgs.push(`Meta de hoje batida${plus(xp("daily_goal"))}`);
    else if (e.type === "achievement") msgs.push(`Conquista desbloqueada: ${achievementInfo(e.id).title}`);
  }
  // vários módulos concluídos no mesmo pulso (submódulos) viram um aviso só
  return [...new Set(msgs)];
}
