// Progresso simulado (Etapa 6) para `npm run dev` e testes. Espelha as regras PRINCIPAIS do
// backend (crédito entre pulsos "tocando" com intervalo ≤ 30 s, trechos limitados ao tempo real,
// conclusão ≥ 90% uma única vez), sem virada das 04:00, sequência ou conquistas: essas regras
// são testadas no Rust. O painel de estudo vem pronto de `state.studyStats` nos testes.
import type { CourseProgress, CourseSummary, LessonView, ModuleView, GameEvent, LastWatched, LessonProgress, PulseDto, PulseOutcome, StudyStats } from "./ipc";
import { mockCourse, mockCourses, mockLessonContext } from "./ipc-mock-catalog";

export type MockProgressState = {
  /** Todos os pulsos recebidos, na ordem (para os testes conferirem o que o player reporta). */
  pulses: PulseDto[];
  lessonProgress: Record<string, LessonProgress & { intervals: [number, number][] }>;
  sessions: Record<string, { seq: number; atMs: number; playing: boolean; courseId: string; lessonId: string }>;
  /** Painel de estudo devolvido por progress_study (null = tudo zerado). */
  studyStats: StudyStats | null;
  /** progress_* falham (estado de erro). */
  failProgress: boolean;
};

export const freshProgress = (): MockProgressState => ({ pulses: [], lessonProgress: {}, sessions: {}, studyStats: null, failProgress: false });

const MAX_GAP_MS = 30_000;

function union(list: [number, number][], seg: [number, number]): [[number, number][], number] {
  const all = [...list, seg].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of all) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return [out, out.reduce((t, [a, b]) => t + (b - a), 0)];
}

export function mockPulse(st: MockProgressState, p: PulseDto, now = Date.now()): PulseOutcome {
  if (st.failProgress) throw { code: "internal", message: "Falha simulada ao gravar o progresso." };
  const ctx = mockLessonContext(p.courseId, p.lessonId);
  if (!ctx) throw { code: "invalid", message: "Aula não encontrada neste curso." };
  st.pulses.push(structuredClone(p));
  const prev = st.sessions[p.sessionId];
  if (prev && (prev.courseId !== p.courseId || prev.lessonId !== p.lessonId)) throw { code: "invalid", message: "A sessão pertence a outra aula." };
  const out: PulseOutcome = { accepted: false, creditedMs: 0, day: "", dayWatchedMs: 0, lessonWatchedMs: 0, events: [] };
  if (prev && p.seq <= prev.seq) return out;
  const gap = prev ? now - prev.atMs : 0;
  const credited = prev?.playing && gap > 0 && gap <= MAX_GAP_MS ? gap : 0;
  st.sessions[p.sessionId] = { seq: p.seq, atMs: now, playing: p.playing, courseId: p.courseId, lessonId: p.lessonId };

  const duration = ctx.lesson.durationMs ? ctx.lesson.durationMs / 1000 : p.durationS;
  const lp = (st.lessonProgress[p.lessonId] ??= {
    lessonId: p.lessonId,
    courseId: p.courseId,
    durationS: duration,
    positionS: 0,
    coveredS: 0,
    watchedMs: 0,
    completed: false,
    lastWatchedAtMs: now,
    intervals: [],
  });
  lp.positionS = p.positionS;
  lp.watchedMs += credited;
  lp.lastWatchedAtMs = Math.max(lp.lastWatchedAtMs, now);
  const events: GameEvent[] = [];
  if (p.played && p.played[1] > p.played[0]) {
    const from = Math.max(0, p.played[0]);
    const to = Math.min(from + (credited / 1000) * 2 + 2, p.played[1], duration ?? Infinity);
    if (to > from) [lp.intervals, lp.coveredS] = union(lp.intervals, [from, to]);
    if (!lp.completed && duration && lp.coveredS >= duration * 0.9) {
      lp.completed = true;
      events.push({ type: "lesson_completed", lessonId: p.lessonId }, { type: "xp", kind: "lesson", amount: 10 });
    }
  }
  return { ...out, accepted: true, creditedMs: credited, lessonWatchedMs: lp.watchedMs, events };
}

const strip = ({ intervals: _i, ...lp }: MockProgressState["lessonProgress"][string]): LessonProgress => lp;

export function mockCourseProgress(st: MockProgressState, courseId: string): CourseProgress {
  if (st.failProgress) throw { code: "internal", message: "Falha simulada ao ler o progresso." };
  return { courseId, lessons: Object.values(st.lessonProgress).filter((l) => l.courseId === courseId).map(strip) };
}

export function mockLessonProgress(st: MockProgressState, lessonId: string): LessonProgress | null {
  if (st.failProgress) throw { code: "internal", message: "Falha simulada ao ler o progresso." };
  const lp = st.lessonProgress[lessonId];
  return lp ? strip(lp) : null;
}

export function mockLastWatched(st: MockProgressState): LastWatched | null {
  if (st.failProgress) throw { code: "internal", message: "Falha simulada ao ler o progresso." };
  const last = Object.values(st.lessonProgress).sort((a, b) => b.lastWatchedAtMs - a.lastWatchedAtMs)[0];
  return last ? { courseId: last.courseId, lessonId: last.lessonId, positionS: last.positionS, durationS: last.durationS, atMs: last.lastWatchedAtMs } : null;
}

/** Dia lógico (virada às 04:00 locais) no formato AAAA-MM-DD. */
function logicalDay(ms: number): string {
  const d = new Date(ms - 4 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Mesma ordem e ids de `gamification::all_achievements` (Rust). */
export const ACHIEVEMENT_IDS = [
  "first_lesson",
  "first_course",
  "streak_3",
  "streak_7",
  "streak_30",
  "streak_100",
  "hours_10",
  "hours_50",
  "hours_100",
  "first_module:programacao",
  "first_module:inteligencia-artificial",
  "first_module:ciberseguranca",
  "first_module:banco-de-dados",
  "first_module:devops",
  "first_module:desenvolvimento-web",
  "first_module:ferramentas",
  "first_module:design",
  "first_module:mobile",
] as const;

export function mockStudy(st: MockProgressState, now = Date.now()): StudyStats {
  if (st.failProgress) throw { code: "internal", message: "Falha simulada ao ler o progresso." };
  if (st.studyStats) return structuredClone(st.studyStats);
  const today = logicalDay(now);
  return {
    today,
    todayWatchedMs: 0,
    goalMs: 3_600_000,
    goalMet: false,
    streak: { current: 0, best: 0, todayMet: false, atRisk: true },
    totalWatchedMs: 0,
    xp: 0,
    level: 1,
    levelXp: 0,
    nextLevelXp: 100,
    recentDays: Array.from({ length: 14 }, (_, i) => ({ day: logicalDay(now - (13 - i) * 86_400_000), watchedMs: 0, goalMet: false })),
    achievements: ACHIEVEMENT_IDS.map((id) => ({ id, unlockedAtMs: null, day: null })),
  };
}

export function mockOverview(st: MockProgressState): CourseSummary[] {
  if (st.failProgress) throw { code: "internal", message: "Falha simulada ao ler o progresso." };
  const out: CourseSummary[] = [];
  for (const c of mockCourses()) {
    const d = mockCourse(c.driveId);
    if (!d) continue;
    const ids: string[] = [];
    const walk = (ls: LessonView[], ms: ModuleView[]) => {
      ids.push(...ls.map((l) => l.driveId));
      ms.forEach((m) => walk(m.lessons, m.modules));
    };
    walk(d.lessons, d.modules);
    const rows = ids.map((id) => st.lessonProgress[id]).filter((r) => r && r.courseId === c.driveId);
    if (!rows.length) continue;
    out.push({
      courseId: c.driveId,
      lessons: ids.length,
      completed: rows.filter((r) => r.completed).length,
      started: rows.length,
      lastWatchedAtMs: Math.max(...rows.map((r) => r.lastWatchedAtMs)),
    });
  }
  return out;
}

/** Semeia progresso de aulas (testes e página de demonstração). */
export function seedLesson(st: MockProgressState, lp: Partial<LessonProgress> & { lessonId: string; courseId: string }) {
  st.lessonProgress[lp.lessonId] = {
    durationS: null,
    positionS: 0,
    coveredS: 0,
    watchedMs: 0,
    completed: false,
    lastWatchedAtMs: Date.now(),
    intervals: [],
    ...lp,
  };
}
