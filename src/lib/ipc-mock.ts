// Backend simulado para rodar a interface no navegador (`npm run dev`) e nos testes,
// sem Tauri e sem Google. Nunca é usado dentro do app empacotado.

type Dict = Record<string, unknown>;

const GB = 1024 ** 3;
const state = {
  hasClientConfig: true,
  signedIn: false,
  cacheLimit: 2 * GB,
  cacheUsed: 0.35 * GB,
  loginCancel: null as null | (() => void),
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const account = { name: "Conta de demonstração", email: "demo@exemplo.com" };

function status() {
  if (!state.hasClientConfig) return { state: "needs_client_config" };
  if (state.signedIn) return { state: "signed_in", account, offline: false };
  return { state: "signed_out", notice: null };
}

export async function mockInvoke<T>(cmd: string, args?: Dict): Promise<T> {
  await sleep(120);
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
      return r({ version: "0.1.0", schemaVersion: 1, dataDir: "(navegador — modo demonstração)", migratedFrom: null });
    default:
      throw { code: "unknown_command", message: `comando simulado desconhecido: ${cmd}` };
  }
}
