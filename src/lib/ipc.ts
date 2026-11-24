// Camada tipada de comunicação com o backend Rust.
// A interface nunca recebe tokens: só estados e dados de exibição.
import { invoke } from "@tauri-apps/api/core";
import { mockInvoke } from "./ipc-mock";

export type Account = { name: string | null; email: string | null };

export type AuthStatus =
  | { state: "needs_client_config" }
  | { state: "signed_out"; notice: string | null }
  | { state: "signed_in"; account: Account; offline: boolean };

export type AppSettings = { cacheLimitBytes: number };
export type CacheUsage = { used_bytes: number; limit_bytes: number; blocks: number };
export type AppInfo = { version: string; schemaVersion: number; dataDir: string; migratedFrom: number | null };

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
};

/** Abre o seletor de arquivo nativo (só no app). */
export async function pickJsonFile(): Promise<string | null> {
  if (!isTauri()) return "C:/demo/client_secret.json";
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, directory: false, filters: [{ name: "JSON", extensions: ["json"] }] });
  return typeof r === "string" ? r : null;
}
