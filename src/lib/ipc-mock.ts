// Backend simulado para rodar a interface no navegador (`npm run dev`) e nos testes,
// sem Tauri e sem Google. Nunca é usado dentro do app empacotado.
import type { FolderEntry, FolderSummary, LibraryView, Root, SyncFinished, SyncProgress, SyncRun, Totals } from "./ipc";

type Dict = Record<string, unknown>;

const GB = 1024 ** 3;

/** Árvore simulada do Meu Drive (só pastas importam para o seletor). */
const TREE: Record<string, FolderEntry[]> = {
  root: [
    { id: "lib", name: "Backup de cursos" },
    { id: "photos", name: "Fotos" },
  ],
  lib: [
    { id: "c1", name: "01 - Lógica de programação" },
    { id: "c2", name: "02 - JavaScript moderno" },
    { id: "c3", name: "10 - React avançado" },
  ],
  photos: [],
  c1: [{ id: "c1m1", name: "Mod 01 - Introdução" }],
  c2: [],
  c3: [],
  c1m1: [],
};
const NAMES: Record<string, string> = Object.fromEntries(Object.values(TREE).flat().map((f) => [f.id, f.name]));

const FOLDERS: FolderSummary[] = [
  { driveId: "c1", name: "01 - Lógica de programação", videos: 42, bytes: 3.1 * GB, durationMs: 9.5 * 3600_000 },
  { driveId: "c2", name: "02 - JavaScript moderno", videos: 64, bytes: 5.4 * GB, durationMs: 14 * 3600_000 },
  { driveId: "c3", name: "10 - React avançado", videos: 51, bytes: 4.2 * GB, durationMs: 11.2 * 3600_000 },
];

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
  if (state.signedIn) return { state: "signed_in", account, offline: false };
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
    case "auth_reconnect":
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
    default:
      throw { code: "unknown_command", message: `comando simulado desconhecido: ${cmd}` };
  }
}
