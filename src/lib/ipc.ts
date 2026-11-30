// Camada tipada de comunicação com o backend Rust.
// A interface nunca recebe tokens: só estados e dados de exibição.
import { invoke } from "@tauri-apps/api/core";
import { mockInvoke, mockSubscribe } from "./ipc-mock";

export type Account = { name: string | null; email: string | null };

export type AuthStatus =
  | { state: "needs_client_config" }
  | { state: "signed_out"; notice: string | null }
  | { state: "signed_in"; account: Account; offline: boolean };

export type AppSettings = { cacheLimitBytes: number };
export type CacheUsage = { used_bytes: number; limit_bytes: number; blocks: number };
export type AppInfo = { version: string; schemaVersion: number; dataDir: string; migratedFrom: number | null };

// ---- Biblioteca / sincronização (Etapa 2) ----
export type Root = { id: number; driveId: string; name: string; active: boolean; available: boolean; addedAt: string };
export type SyncState = { lastSuccessAt: string | null; lastFullSyncAt: string | null };
export type Totals = { folders: number; files: number; videos: number; bytes: number; durationMs: number };
export type SyncPhase = "starting" | "scanning" | "fetching_changes" | "scanning_new_folders" | "committing";
export type SyncProgress = {
  runId: number;
  mode: string;
  phase: SyncPhase;
  foldersScanned: number;
  itemsFound: number;
  videosFound: number;
  bytesFound: number;
  changesSeen: number;
  requests: number;
  elapsedMs: number;
};
export type RunStatus = "running" | "success" | "failed" | "cancelled" | "interrupted";
export type SyncRun = {
  id: number;
  rootId: number;
  requestedMode: "full" | "incremental";
  effectiveMode: "full" | "incremental" | null;
  status: RunStatus;
  startedAt: string;
  finishedAt: string | null;
  folders: number | null;
  files: number | null;
  videos: number | null;
  bytes: number | null;
  added: number | null;
  updated: number | null;
  moved: number | null;
  removed: number | null;
  restored: number | null;
  changesSeen: number | null;
  requests: number | null;
  note: string | null;
  errorCode: string | null;
  errorMessage: string | null;
};
export type LibraryView = {
  root: Root | null;
  state: SyncState;
  lastRun: SyncRun | null;
  totals: Totals | null;
  running: SyncProgress | null;
};
export type FolderEntry = { id: string; name: string };
export type FolderSummary = { driveId: string; name: string; videos: number; bytes: number; durationMs: number };
export type SyncFinished = { ok: boolean; run: SyncRun | null; error: { code: string; message: string } | null };

// ---- Catálogo classificado (Etapa 3.4) — somente leitura do banco local ----
export type CourseCard = {
  driveId: string;
  title: string;
  number: string | null;
  position: number;
  collection: string | null;
  declaredHours: number | null;
  modules: number;
  lessons: number;
  materials: number;
  durationMs: number;
  lessonsWithoutDuration: number;
  /** Ordem entre os cursos visíveis com o mesmo número (1 = primeiro). O 2º "31" é 2 (XF-031B). */
  ordinal: number;
};
export type MaterialView = { driveId: string; title: string; kind: string | null; size: number | null };
export type LessonView = {
  /** Identidade da aula = arquivo de vídeo no Drive (usada pelo player futuro). */
  driveId: string;
  title: string;
  number: string | null;
  position: number;
  durationMs: number | null;
  tags: string[];
  attachments: MaterialView[];
};
export type MaterialGroupView = { driveId: string; title: string; materials: MaterialView[] };
export type ModuleView = {
  driveId: string;
  title: string;
  number: string | null;
  position: number;
  lessons: LessonView[];
  materials: MaterialView[];
  groups: MaterialGroupView[];
  modules: ModuleView[];
  lessonCount: number;
  durationMs: number;
};
export type CourseDetail = {
  course: CourseCard;
  lessons: LessonView[];
  modules: ModuleView[];
  materials: MaterialView[];
  groups: MaterialGroupView[];
};
/** Curso que existe no Drive, mas está sem vídeos (oculto do catálogo): só o número. */
export type UnavailableCourse = { number: string };
export type DriveEntry = { driveId: string; name: string; kind: string; size: number | null; durationMs: number | null; children: number };
export type DriveListing = { folder: DriveEntry; ancestors: DriveEntry[]; entries: DriveEntry[] };

// ---- Pendências de revisão (Etapa 3.5) — somente consulta ----
export type PendingCategory = "unknown" | "empty_or_aux" | "material" | "structure" | "numbering";
export type PendingItem = {
  driveId: string;
  category: PendingCategory;
  role: string;
  kind: string;
  title: string;
  originalName: string;
  reasons: string[];
  band: "low" | "medium" | "high";
  location: string[];
  openFolderId: string | null;
};

// ---- Player (Etapa 4) — sem tokens; a URL aponta só para o proxy local (127.0.0.1) ----
export type ModuleRef = { driveId: string; title: string; number: string | null };
export type LessonRef = { driveId: string; title: string; number: string | null; moduleTitle: string | null };
export type LessonContext = {
  course: CourseCard;
  lesson: LessonView;
  /** Módulos do curso até a aula (do mais externo ao imediato). */
  modules: ModuleRef[];
  siblings: LessonView[];
  /** Posição 1-based no curso. */
  index: number;
  total: number;
  previous: LessonRef | null;
  next: LessonRef | null;
  moduleMaterials: MaterialView[];
  moduleGroups: MaterialGroupView[];
  courseMaterials: MaterialView[];
  courseGroups: MaterialGroupView[];
};
export type PlayerSource = { url: string; sizeBytes: number; cacheOnly: boolean; cacheable: boolean; changedSinceSync: boolean };
export type RetryHint = "auto" | "reopen" | "when_online" | "never";
export type PlayerDiagnosis = { code: string; retry: RetryHint; message: string };
export type PlayerPrefs = { volume: number; muted: boolean; rate: number };
/** Trechos da aula no cache local (bytes reais; tempo aproximado proporcional ao byte). */
export type CachedRange = { startByte: number; endByte: number; startMs: number | null; endMs: number | null };
export type CachedRanges = { sizeBytes: number; durationMs: number | null; ranges: CachedRange[] };
export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export const DEFAULT_PLAYER_PREFS: PlayerPrefs = { volume: 1, muted: false, rate: 1 };

/** Valida preferências lidas do backend antes de aplicar (mesmas regras do Rust). */
export function sanitizePlayerPrefs(p: unknown): PlayerPrefs {
  if (!p || typeof p !== "object") return { ...DEFAULT_PLAYER_PREFS };
  const o = p as Record<string, unknown>;
  const volume = typeof o.volume === "number" && Number.isFinite(o.volume) && o.volume >= 0 && o.volume <= 1 ? o.volume : DEFAULT_PLAYER_PREFS.volume;
  const muted = typeof o.muted === "boolean" ? o.muted : DEFAULT_PLAYER_PREFS.muted;
  const rate = typeof o.rate === "number" && (PLAYBACK_RATES as readonly number[]).includes(o.rate) ? o.rate : DEFAULT_PLAYER_PREFS.rate;
  return { volume, muted, rate };
}

// ---- Progresso e gamificação (Etapa 6) — tudo calculado no backend, só no banco local ----
/** Pulso do player: só o estado REAL da reprodução. O horário é sempre o do backend. */
export type PulseDto = {
  sessionId: string;
  seq: number;
  courseId: string;
  lessonId: string;
  /** Tocando de verdade: sem pausa, carregamento, erro, recuperação, e com a janela visível. */
  playing: boolean;
  positionS: number;
  durationS: number | null;
  /** Trecho [de, até) tocado continuamente desde o pulso anterior (s). */
  played: [number, number] | null;
  /** `getTimezoneOffset()` (minutos): virada do dia às 04:00 locais. */
  tzOffsetMin: number;
};

export type GameEvent =
  | { type: "lesson_completed"; lessonId: string }
  | { type: "module_completed"; moduleId: string }
  | { type: "course_completed"; courseId: string }
  | { type: "daily_goal_met"; day: string }
  | { type: "xp"; kind: "daily_goal" | "lesson" | "module" | "course"; amount: number }
  | { type: "achievement"; id: string };

export type PulseOutcome = {
  accepted: boolean;
  creditedMs: number;
  day: string;
  dayWatchedMs: number;
  lessonWatchedMs: number;
  events: GameEvent[];
};

export type LessonProgress = {
  lessonId: string;
  courseId: string;
  durationS: number | null;
  positionS: number;
  coveredS: number;
  watchedMs: number;
  completed: boolean;
  lastWatchedAtMs: number;
};
export type CourseProgress = { courseId: string; lessons: LessonProgress[] };
/** Resumo por curso: só aulas visíveis no catálogo; cursos sem progresso não aparecem. */
export type CourseSummary = { courseId: string; lessons: number; completed: number; started: number; lastWatchedAtMs: number | null };
export type LastWatched = { courseId: string; lessonId: string; positionS: number; durationS: number | null; atMs: number };

export type Streak = { current: number; best: number; todayMet: boolean; atRisk: boolean };
export type DayStat = { day: string; watchedMs: number; goalMet: boolean };
export type AchievementState = { id: string; unlockedAtMs: number | null; day: string | null };
export type StudyStats = {
  today: string;
  todayWatchedMs: number;
  goalMs: number;
  goalMet: boolean;
  streak: Streak;
  totalWatchedMs: number;
  xp: number;
  level: number;
  levelXp: number;
  nextLevelXp: number;
  recentDays: DayStat[];
  achievements: AchievementState[];
};

/** Fuso do app para o backend (minutos que se somam à hora local para obter UTC). */
export const tzOffsetMin = (): number => new Date().getTimezoneOffset();

export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const isTauri = (): boolean => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    if (!isTauri()) return await mockInvoke<T>(cmd, args);
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw toAppError(e);
  }
}

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (e && typeof e === "object" && "code" in e && "message" in e) {
    const o = e as { code: unknown; message: unknown };
    return new AppError(String(o.code), String(o.message));
  }
  return new AppError("internal", e instanceof Error ? e.message : String(e));
}

export const api = {
  authStatus: () => call<AuthStatus>("auth_status"),
  reconnect: () => call<AuthStatus>("auth_reconnect"),
  importClientConfig: (path: string) => call<AuthStatus>("auth_import_client_config", { path }),
  login: () => call<AuthStatus>("auth_login"),
  cancelLogin: () => call<void>("auth_cancel_login"),
  logout: () => call<AuthStatus>("auth_logout"),
  settings: () => call<AppSettings>("settings_get"),
  setCacheLimit: (bytes: number) => call<AppSettings>("settings_set_cache_limit", { bytes }),
  cacheUsage: () => call<CacheUsage>("cache_usage"),
  clearCache: () => call<CacheUsage>("cache_clear"),
  appInfo: () => call<AppInfo>("app_info"),
  library: () => call<LibraryView>("library_get"),
  browse: (parentId: string | null) => call<FolderEntry[]>("library_browse", { parentId }),
  setRoot: (driveId: string) => call<LibraryView>("library_set_root", { driveId }),
  libraryFolders: () => call<FolderSummary[]>("library_folders"),
  syncHistory: (limit = 10) => call<SyncRun[]>("sync_history", { limit }),
  syncStart: (mode: "full" | "incremental") => call<void>("sync_start", { mode }),
  syncCancel: () => call<void>("sync_cancel"),
  catalogCourses: () => call<CourseCard[]>("catalog_courses"),
  catalogCourse: (courseId: string) => call<CourseDetail>("catalog_course", { courseId }),
  driveStructure: (folderId: string | null) => call<DriveListing>("drive_structure", { folderId }),
  catalogPending: () => call<PendingItem[]>("catalog_pending"),
  catalogUnavailable: () => call<UnavailableCourse[]>("catalog_unavailable"),
  followedTrail: () => call<string | null>("trail_followed_get"),
  setFollowedTrail: (slug: string | null) => call<string | null>("trail_follow_set", { slug }),
  playerLesson: (courseId: string, lessonId: string) => call<LessonContext>("player_lesson", { courseId, lessonId }),
  playerSource: (lessonId: string) => call<PlayerSource>("player_source", { lessonId }),
  playerDiagnose: (lessonId: string) => call<PlayerDiagnosis | null>("player_diagnose", { lessonId }),
  playerCachedRanges: (lessonId: string) => call<CachedRanges | null>("player_cached_ranges", { lessonId }),
  playerPrefs: () => call<PlayerPrefs>("player_prefs_get"),
  setPlayerPrefs: (prefs: PlayerPrefs) => call<PlayerPrefs>("player_prefs_set", { prefs }),
  progressPulse: (pulse: PulseDto) => call<PulseOutcome>("progress_pulse", { pulse }),
  progressCourse: (courseId: string) => call<CourseProgress>("progress_course", { courseId }),
  progressLesson: (lessonId: string) => call<LessonProgress | null>("progress_lesson", { lessonId }),
  progressLast: () => call<LastWatched | null>("progress_last"),
  progressOverview: () => call<CourseSummary[]>("progress_overview"),
  progressStudy: () => call<StudyStats>("progress_study", { tzOffsetMin: tzOffsetMin() }),
};

/**
 * Tela cheia da JANELA do app (no WebView2, a tela cheia do elemento cobre só a janela).
 * No navegador (modo demonstração/testes) usa a API de tela cheia do documento, se houver.
 */
export async function setWindowFullscreen(on: boolean): Promise<void> {
  if (isTauri()) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setFullscreen(on);
    return;
  }
  try {
    if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen?.();
    if (!on && document.fullscreenElement) await document.exitFullscreen?.();
  } catch {
    // navegador recusou: a interface continua no modo "tela cheia" visual
  }
}

type SyncHandlers = { progress: (p: SyncProgress) => void; finished: (f: SyncFinished) => void };

/** Assina os eventos de sincronização. Devolve a função para cancelar a assinatura. */
export function onSyncEvents(h: SyncHandlers): () => void {
  if (!isTauri()) return mockSubscribe(h);
  let disposed = false;
  const unlisteners: Array<() => void> = [];
  void import("@tauri-apps/api/event").then(async ({ listen }) => {
    const a = await listen<SyncProgress>("sync://progress", (e) => h.progress(e.payload));
    const b = await listen<SyncFinished>("sync://finished", (e) => h.finished(e.payload));
    if (disposed) {
      a();
      b();
    } else unlisteners.push(a, b);
  });
  return () => {
    disposed = true;
    unlisteners.forEach((u) => u());
  };
}

/** Abre o seletor de arquivo nativo (só no app). */
export async function pickJsonFile(): Promise<string | null> {
  if (!isTauri()) return "C:/demo/client_secret.json";
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, directory: false, filters: [{ name: "JSON", extensions: ["json"] }] });
  return typeof r === "string" ? r : null;
}
