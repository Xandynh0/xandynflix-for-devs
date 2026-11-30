// Janela do app oculta? (Etapa 6.6) Usado para NÃO contar tempo de estudo com o app minimizado.
//
// No WebView2 do Tauri, minimizar a janela NÃO muda `document.visibilityState` (validado no app
// real: continua "visible"). Por isso, dentro do app, o estado vem da própria janela
// (`isMinimized` / `isVisible`), conferido a cada redimensionamento/troca de foco (minimizar e
// restaurar disparam os dois) e, por garantia, a cada `pollMs`. No navegador (testes/demonstração),
// só `visibilitychange`. Visível sem foco conta como visível (decisão 2).
import { isTauri } from "./ipc";

export const windowStateConfig = { pollMs: 3000 };

export function watchWindowHidden(onChange: (hidden: boolean) => void): () => void {
  let disposed = false;
  let last: boolean | null = null;
  const emit = (hidden: boolean) => {
    if (disposed || hidden === last) return;
    last = hidden;
    onChange(hidden);
  };
  const docHidden = () => document.visibilityState === "hidden";

  let check = () => emit(docHidden());
  const unlisten: Array<() => void> = [];
  let timer: ReturnType<typeof setInterval> | null = null;

  if (isTauri()) {
    void import("@tauri-apps/api/window")
      .then(async ({ getCurrentWindow }) => {
        const w = getCurrentWindow();
        check = () =>
          void Promise.all([w.isMinimized(), w.isVisible()])
            .then(([min, vis]) => emit(min || !vis || docHidden()))
            .catch(() => emit(docHidden()));
        const a = await w.onResized(() => check());
        const b = await w.onFocusChanged(() => check());
        if (disposed) {
          a();
          b();
        } else unlisten.push(a, b);
        check();
      })
      .catch(() => undefined);
    timer = setInterval(() => check(), windowStateConfig.pollMs);
  }

  const onVis = () => check();
  document.addEventListener("visibilitychange", onVis);
  check();

  return () => {
    disposed = true;
    if (timer) clearInterval(timer);
    document.removeEventListener("visibilitychange", onVis);
    unlisten.forEach((u) => u());
  };
}
