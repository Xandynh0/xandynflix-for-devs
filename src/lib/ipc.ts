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
};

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
