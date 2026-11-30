// Backend simulado para rodar a interface no navegador (`npm run dev`) e nos testes,
// sem Tauri e sem Google. Nunca é usado dentro do app empacotado.
import type { CachedRanges, FolderEntry, FolderSummary, LibraryView, PlayerDiagnosis, PlayerPrefs, PulseDto, Root, SyncFinished, SyncProgress, SyncRun, Totals } from "./ipc";
import { PLAYBACK_RATES } from "./ipc";
import { MOCK_COURSES, mockCourse, mockCourses, mockDrive, mockLessonContext, mockPending } from "./ipc-mock-catalog";
import { freshProgress, mockCourseProgress, mockLastWatched, mockLessonProgress, mockOverview, mockPulse, mockStudy } from "./ipc-mock-progress";

type Dict = Record<string, unknown>;

const GB = 1e9;

/** Árvore simulada do Meu Drive (só pastas importam para o seletor). */
const TREE: Record<string, FolderEntry[]> = {
  root: [
    { id: "lib", name: "Backup de cursos" },
    { id: "photos", name: "Fotos" },
  ],
  lib: MOCK_COURSES.map((c) => ({ id: c.id, name: c.orig })),
  photos: [],
  ...Object.fromEntries(MOCK_COURSES.map((c) => [c.id, c.modules.map((m) => ({ id: m.id, name: m.orig }))])),
};
const NAMES: Record<string, string> = Object.fromEntries(Object.values(TREE).flat().map((f) => [f.id, f.name]));

const FOLDERS: FolderSummary[] = mockCourses().map((c) => ({
  driveId: c.driveId,
  name: MOCK_COURSES.find((m) => m.id === c.driveId)!.orig,
  videos: c.lessons,
  bytes: c.lessons * 9e7,
  durationMs: c.durationMs,
}));

type Handlers = { progress: (p: SyncProgress) => void; finished: (f: SyncFinished) => void };

function freshState() {
  return {
    hasClientConfig: true,
    signedIn: false,
    cacheLimit: 2 * GB,
    cacheUsed: 0.35 * GB,
    loginCancel: null as null | (() => void),
    roots: [] as Root[],
    synced: new Set<number>(),
    runs: [] as SyncRun[],
    running: null as null | { progress: SyncProgress; cancel: () => void },
    lastSuccessAt: null as string | null,
    lastFullSyncAt: null as string | null,
    /** Duração da sincronização simulada (ms). */
    syncDurationMs: 900,
    /** Próxima sincronização falha com este erro. */
    failNextSync: null as null | { code: string; message: string },
    /** Consultas do catálogo falham (testes de estado de erro). */
    failCatalog: false,
    /** Biblioteca sincronizada mas sem cursos visíveis. */
    emptyCatalog: false,
    /** Pendências: "mock" (fictícias), "none" (estado vazio) ou "error". */
    pending: "mock" as "mock" | "none" | "error",
    /** Preferências do player gravadas em `settings` (chave player_prefs). `unknown` = valor bruto. */
    playerPrefs: null as unknown,
    playerPrefsWrites: 0,
    /** Próximas aberturas do vídeo falham com este erro. */
    playerSourceError: null as null | { code: string; message: string },
    /** Resposta de player_diagnose. */
    playerDiagnosis: null as PlayerDiagnosis | null,
    playerSourceCalls: 0,
    /** Abertura sem conexão (só cache) / versão diferente da última sincronização. */
    playerCacheOnly: false,
    playerChangedSinceSync: false,
    /** Curso cujas aulas deixaram de estar disponíveis (módulos sem aulas reproduzíveis). */
    emptyCourseId: null as string | null,
    /** Falhas consumidas uma por abertura (antes de `playerSourceError`). */
    playerSourceErrors: [] as { code: string; message: string }[],
    /** Diagnósticos consumidos um por consulta (depois, `playerDiagnosis`). */
    playerDiagnoses: [] as (PlayerDiagnosis | null)[],
    playerDiagnoseCalls: 0,
    /** Sessão sem conexão com o Google (modo offline). */
    offline: false,
    /** A reconexão encontra a rede de volta? */
    reconnectRestores: true,
    reconnectCalls: 0,
    /** Trechos reais do cache para player_cached_ranges (null = sem versão conhecida). */
    playerCachedRanges: null as CachedRanges | null,
    /** Números de cursos sem vídeos no Drive (catalog_unavailable). Fictícios: o 89 não existe no simulador. */
    unavailable: ["89"] as string[],
    /** Trilha seguida (settings `followed_trail`) e quantas gravações houve. */
    followedTrail: null as string | null,
    followWrites: 0,
    /** Progresso e gamificação (Etapa 6). */
    progress: freshProgress(),
  };
}

let state = freshState();
const subscribers = new Set<Handlers>();

/** Controle do backend simulado (testes). */
export const mockControl = {
  reset(over: Partial<ReturnType<typeof freshState>> = {}) {
    state = { ...freshState(), ...over };
  },
  get state() {
    return state;
  },
};

export function mockSubscribe(h: Handlers): () => void {
  subscribers.add(h);
  return () => subscribers.delete(h);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const account = { name: "Conta de demonstração", email: "demo@exemplo.com" };
const now = () => new Date().toISOString();

function status() {
  if (!state.hasClientConfig) return { state: "needs_client_config" };
  if (state.signedIn) return { state: "signed_in", account, offline: state.offline };
  return { state: "signed_out", notice: null };
}

const activeRoot = () => state.roots.find((r) => r.active) ?? null;

function totals(): Totals | null {
  const r = activeRoot();
  if (!r) return null;
  if (!state.synced.has(r.id)) return { folders: 0, files: 0, videos: 0, bytes: 0, durationMs: 0 };
  return {
    folders: 9,
    files: FOLDERS.reduce((a, f) => a + f.videos, 0) + 1,
    videos: FOLDERS.reduce((a, f) => a + f.videos, 0),
    bytes: FOLDERS.reduce((a, f) => a + f.bytes, 0),
    durationMs: FOLDERS.reduce((a, f) => a + f.durationMs, 0),
  };
}

function library(): LibraryView {
  const r = activeRoot();
  return {
    root: r,
    state: { lastSuccessAt: state.lastSuccessAt, lastFullSyncAt: state.lastFullSyncAt },
    lastRun: r ? (state.runs.filter((x) => x.rootId === r.id).at(-1) ?? null) : null,
    totals: totals(),
    running: state.running?.progress ?? null,
  };
}

function startSync(mode: "full" | "incremental") {
  const root = activeRoot();
  if (!root) throw { code: "no_root", message: "Escolha a pasta da biblioteca primeiro." };
  if (state.running) throw { code: "busy", message: "Já existe uma sincronização em andamento." };
  const effective = state.synced.has(root.id) ? mode : "full";
  const run: SyncRun = {
    id: state.runs.length + 1,
    rootId: root.id,
    requestedMode: mode,
    effectiveMode: null,
    status: "running",
    startedAt: now(),
    finishedAt: null,
    folders: null,
    files: null,
    videos: null,
    bytes: null,
    added: null,
    updated: null,
    moved: null,
    removed: null,
    restored: null,
    changesSeen: null,
    requests: null,
    note: null,
    errorCode: null,
    errorMessage: null,
  };
  state.runs.push(run);
  const progress: SyncProgress = {
    runId: run.id,
    mode: effective,
    phase: "starting",
    foldersScanned: 0,
    itemsFound: 0,
    videosFound: 0,
    bytesFound: 0,
    changesSeen: 0,
    requests: 0,
    elapsedMs: 0,
  };
  const steps = 6;
  let i = 0;
  const emit = () => subscribers.forEach((s) => s.progress({ ...progress }));
  const finish = (fin: SyncFinished) => {
    clearInterval(timer);
    state.running = null;
    subscribers.forEach((s) => s.finished(fin));
  };
  const timer = setInterval(() => {
    i += 1;
    progress.elapsedMs = Math.round((state.syncDurationMs / steps) * i);
    progress.requests = i * 4;
    progress.phase = i < steps - 1 ? (effective === "full" ? "scanning" : "fetching_changes") : "committing";
    progress.foldersScanned = Math.round((9 * i) / steps);
    progress.itemsFound = Math.round((170 * i) / steps);
    progress.videosFound = Math.round((157 * i) / steps);
    progress.bytesFound = Math.round(((12.7 * GB) * i) / steps);
    emit();
    if (i < steps) return;
    if (state.failNextSync) {
      const error = state.failNextSync;
      state.failNextSync = null;
      Object.assign(run, { status: "failed", finishedAt: now(), effectiveMode: effective, errorCode: error.code, errorMessage: error.message });
      return finish({ ok: false, run: { ...run }, error });
    }
    const first = !state.synced.has(root.id);
    state.synced.add(root.id);
    state.lastSuccessAt = now();
    if (effective === "full") state.lastFullSyncAt = state.lastSuccessAt;
    const t = totals()!;
    Object.assign(run, {
      status: "success",
      finishedAt: now(),
      effectiveMode: effective,
      folders: t.folders,
      files: t.files,
      videos: t.videos,
      bytes: t.bytes,
      added: first ? 170 : 0,
      updated: 0,
      moved: 0,
      removed: 0,
      restored: 0,
      changesSeen: 0,
      requests: progress.requests,
    });
    finish({ ok: true, run: { ...run }, error: null });
  }, state.syncDurationMs / steps);
  state.running = {
    progress,
    cancel: () => {
      Object.assign(run, { status: "cancelled", finishedAt: now(), errorCode: "cancelled", errorMessage: "Sincronização cancelada." });
      finish({ ok: false, run: { ...run }, error: { code: "cancelled", message: "Sincronização cancelada." } });
    },
  };
  emit();
}

export async function mockInvoke<T>(cmd: string, args?: Dict): Promise<T> {
  await sleep(60);
  const r = (v: unknown) => v as T;
  switch (cmd) {
    case "auth_status":
      return r(status());
    case "auth_reconnect":
      state.reconnectCalls += 1;
      if (state.reconnectRestores) state.offline = false;
      return r(status());
    case "auth_import_client_config":
      state.hasClientConfig = true;
      return r(status());
    case "auth_login":
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, 1800);
        state.loginCancel = () => {
          clearTimeout(t);
          reject({ code: "cancelled", message: "Login cancelado." });
        };
      });
      state.loginCancel = null;
      state.signedIn = true;
      return r(status());
    case "auth_cancel_login":
      state.loginCancel?.();
      return r(undefined);
    case "auth_logout":
      state.running?.cancel();
      state.signedIn = false;
      state.cacheUsed = 0;
      return r({ state: "signed_out", notice: null });
    case "settings_get":
      return r({ cacheLimitBytes: state.cacheLimit });
    case "settings_set_cache_limit":
      state.cacheLimit = Number(args?.bytes ?? 0);
      state.cacheUsed = Math.min(state.cacheUsed, state.cacheLimit);
      return r({ cacheLimitBytes: state.cacheLimit });
    case "cache_usage":
      return r({ used_bytes: state.cacheUsed, limit_bytes: state.cacheLimit, blocks: Math.round(state.cacheUsed / (2 * 1024 ** 2)) });
    case "cache_clear":
      state.cacheUsed = 0;
      return r({ used_bytes: 0, limit_bytes: state.cacheLimit, blocks: 0 });
    case "app_info":
      return r({ version: "0.1.0", schemaVersion: 2, dataDir: "(navegador — modo demonstração)", migratedFrom: null });
    case "library_get":
      return r(library());
    case "library_browse": {
      const id = (args?.parentId as string | null) ?? "root";
      return r(TREE[id] ?? []);
    }
    case "library_set_root": {
      const driveId = String(args?.driveId);
      if (state.running) throw { code: "busy", message: "Aguarde a sincronização em andamento terminar." };
      state.roots.forEach((x) => (x.active = false));
      let root = state.roots.find((x) => x.driveId === driveId);
      if (root) root.active = true;
      else {
        root = { id: state.roots.length + 1, driveId, name: NAMES[driveId] ?? driveId, active: true, available: true, addedAt: now() };
        state.roots.push(root);
      }
      return r(library());
    }
    case "library_folders": {
      const root = activeRoot();
      return r(root && state.synced.has(root.id) ? FOLDERS : []);
    }
    case "catalog_courses": {
      if (state.failCatalog) throw { code: "database", message: "Falha simulada ao ler o catálogo." };
      const root = activeRoot();
      return r(root && state.synced.has(root.id) && !state.emptyCatalog ? mockCourses() : []);
    }
    case "catalog_course": {
      if (state.failCatalog) throw { code: "database", message: "Falha simulada ao ler o catálogo." };
      const c = mockCourse(String(args?.courseId));
      if (!c) throw { code: "not_found", message: "Curso não encontrado na biblioteca atual." };
      if (state.emptyCourseId === c.course.driveId) {
        return r({
          ...c,
          course: { ...c.course, lessons: 0, durationMs: 0, lessonsWithoutDuration: 0 },
          lessons: [],
          modules: c.modules.map((m) => ({ ...m, lessons: [], lessonCount: 0, durationMs: 0 })),
        });
      }
      return r(c);
    }
    case "catalog_unavailable": {
      const root = activeRoot();
      return r(root && state.synced.has(root.id) ? state.unavailable.map((number) => ({ number })) : []);
    }
    case "trail_followed_get":
      return r(state.followedTrail);
    case "trail_follow_set": {
      const slug = (args?.slug as string | null | undefined) ?? null;
      if (slug !== null && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw { code: "invalid", message: "Trilha inválida." };
      state.followedTrail = slug;
      state.followWrites += 1;
      return r(slug);
    }
    case "catalog_pending": {
      if (state.pending === "error") throw { code: "database", message: "Falha simulada ao ler as pendências." };
      const root = activeRoot();
      if (!root || !state.synced.has(root.id) || state.pending === "none") return r([]);
      return r(mockPending(root.name));
    }
    case "drive_structure": {
      const root = activeRoot();
      if (!root || !state.synced.has(root.id)) throw { code: "no_root", message: "Nenhuma biblioteca selecionada." };
      const l = mockDrive(root.driveId, root.name, (args?.folderId as string | null) ?? null);
      if (!l) throw { code: "not_found", message: "Pasta não encontrada no espelho local." };
      return r(l);
    }
    case "sync_history": {
      const root = activeRoot();
      return r(root ? state.runs.filter((x) => x.rootId === root.id).slice().reverse() : []);
    }
    case "sync_start":
      startSync(args?.mode as "full" | "incremental");
      return r(undefined);
    case "sync_cancel":
      state.running?.cancel();
      return r(undefined);
    case "player_lesson": {
      const ctx = state.emptyCourseId === String(args?.courseId) ? null : mockLessonContext(String(args?.courseId), String(args?.lessonId));
      if (!ctx) throw { code: "not_found", message: "Aula não encontrada neste curso." };
      return r(ctx);
    }
    case "player_source": {
      state.playerSourceCalls += 1;
      const id = String(args?.lessonId);
      const queued = state.playerSourceErrors.shift();
      if (queued) throw queued;
      if (state.playerSourceError) throw state.playerSourceError;
      if (!MOCK_COURSES.some((c) => mockLessonContext(c.id, id))) throw { code: "not_found", message: "Este vídeo não está mais na biblioteca. Sincronize a biblioteca." };
      return r({
        url: `http://127.0.0.1:9/mock/v/${id}`,
        sizeBytes: 9e7,
        cacheOnly: state.playerCacheOnly || state.offline,
        cacheable: true,
        changedSinceSync: state.playerChangedSinceSync,
      });
    }
    case "player_diagnose":
      state.playerDiagnoseCalls += 1;
      return r(state.playerDiagnoses.length ? state.playerDiagnoses.shift()! : state.playerDiagnosis);
    case "player_cached_ranges":
      return r(state.playerCachedRanges);
    case "player_prefs_get":
      // O backend devolve o padrão quando o valor gravado é inválido; o simulador devolve o
      // valor bruto para os testes conferirem a validação também na interface.
      return r(state.playerPrefs ?? { volume: 1, muted: false, rate: 1 });
    case "player_prefs_set": {
      const p = args?.prefs as PlayerPrefs;
      const ok = p && p.volume >= 0 && p.volume <= 1 && typeof p.muted === "boolean" && (PLAYBACK_RATES as readonly number[]).includes(p.rate);
      if (!ok) throw { code: "invalid", message: "Preferências de reprodução inválidas." };
      state.playerPrefs = { ...p };
      state.playerPrefsWrites += 1;
      return r(p);
    }
    case "progress_pulse":
      return r(mockPulse(state.progress, args?.pulse as PulseDto));
    case "progress_course":
      return r(mockCourseProgress(state.progress, String(args?.courseId)));
    case "progress_lesson":
      return r(mockLessonProgress(state.progress, String(args?.lessonId)));
    case "progress_last":
      return r(mockLastWatched(state.progress));
    case "progress_overview":
      return r(mockOverview(state.progress));
    case "progress_study":
      return r(mockStudy(state.progress));
    default:
      throw { code: "unknown_command", message: `comando simulado desconhecido: ${cmd}` };
  }
}
