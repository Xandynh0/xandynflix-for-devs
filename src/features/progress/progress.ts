// Leitura do progresso para a interface (Etapa 6.3). Os números vêm do backend (aulas
// concluídas, trechos cobertos, última posição); aqui só se combinam com a árvore do catálogo.
// Nenhuma porcentagem é inventada: sem registro, a aula está "não iniciada".
import type { CourseDetail, CourseProgress, LessonProgress, LessonView, ModuleView } from "../../lib/ipc";

export type ProgressMap = ReadonlyMap<string, LessonProgress>;

export const toMap = (p: CourseProgress | undefined | null): ProgressMap => new Map((p?.lessons ?? []).map((l) => [l.lessonId, l]));

/** Aulas do curso na ordem de exibição: soltas do curso, depois módulos em profundidade. */
export function orderedLessons(d: Pick<CourseDetail, "lessons" | "modules">): LessonView[] {
  const out: LessonView[] = [...d.lessons];
  const walk = (mods: ModuleView[]) => {
    for (const m of mods) {
      out.push(...m.lessons);
      walk(m.modules);
    }
  };
  walk(d.modules);
  return out;
}

export type LessonStatus = "new" | "started" | "completed";

export function lessonStatus(lp: LessonProgress | undefined): LessonStatus {
  if (!lp) return "new";
  return lp.completed ? "completed" : "started";
}

/** Fração do vídeo efetivamente assistida (trechos distintos), 0..1. Concluída = 1. */
export function lessonRatio(lp: LessonProgress | undefined, durationMs?: number | null): number {
  if (!lp) return 0;
  if (lp.completed) return 1;
  const dur = lp.durationS ?? (durationMs ? durationMs / 1000 : null);
  return dur && dur > 0 ? Math.min(1, lp.coveredS / dur) : 0;
}

export type Counts = { total: number; completed: number; started: number };

export function moduleCounts(m: ModuleView, map: ProgressMap): Counts {
  const c: Counts = { total: 0, completed: 0, started: 0 };
  const add = (ls: LessonView[]) => {
    for (const l of ls) {
      c.total += 1;
      const s = lessonStatus(map.get(l.driveId));
      if (s !== "new") c.started += 1;
      if (s === "completed") c.completed += 1;
    }
  };
  const walk = (x: ModuleView) => {
    add(x.lessons);
    x.modules.forEach(walk);
  };
  walk(m);
  return c;
}

export function courseCounts(d: Pick<CourseDetail, "lessons" | "modules">, map: ProgressMap): Counts {
  const ls = orderedLessons(d);
  const st = ls.map((l) => lessonStatus(map.get(l.driveId)));
  return { total: ls.length, completed: st.filter((s) => s === "completed").length, started: st.filter((s) => s !== "new").length };
}

/**
 * Aula para "Continuar": a última assistida, se não concluída; senão a próxima não concluída
 * depois dela; senão a primeira não concluída do curso. `null` = nada iniciado (use "Começar")
 * ou curso inteiro concluído (veja `courseCounts`).
 */
export function continueLesson(d: Pick<CourseDetail, "lessons" | "modules">, map: ProgressMap, lastLessonId?: string | null): LessonView | null {
  const ls = orderedLessons(d);
  if (!ls.some((l) => map.has(l.driveId))) return null;
  let anchor = lastLessonId ? ls.findIndex((l) => l.driveId === lastLessonId) : -1;
  if (anchor < 0) {
    let best = -1;
    ls.forEach((l, i) => {
      const at = map.get(l.driveId)?.lastWatchedAtMs ?? -1;
      if (at > best) {
        best = at;
        anchor = i;
      }
    });
  }
  const done = (l: LessonView) => map.get(l.driveId)?.completed === true;
  if (!done(ls[anchor])) return ls[anchor];
  return ls.slice(anchor + 1).find((l) => !done(l)) ?? ls.find((l) => !done(l)) ?? null;
}

/** Margens da retomada: perto do início começa do zero; perto do fim também (aula vista). */
export const RESUME_MIN_S = 5;
export const RESUME_END_MARGIN_S = 15;

/** Posição para retomar a aula, ou `null` para começar do início. */
export function resumePosition(lp: LessonProgress | null | undefined, durationS?: number | null): number | null {
  if (!lp || !Number.isFinite(lp.positionS) || lp.positionS < RESUME_MIN_S) return null;
  const dur = durationS ?? lp.durationS;
  if (dur && lp.positionS > dur - RESUME_END_MARGIN_S) return null;
  return lp.positionS;
}

export const percent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);
