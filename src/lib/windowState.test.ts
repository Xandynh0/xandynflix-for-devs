// Etapa 6.6 — janela minimizada não conta como "assistindo". No WebView2 o documento continua
// "visible" ao minimizar; o estado vem da janela do Tauri (simulada aqui).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const win = {
  minimized: false,
  visible: true,
  resized: [] as Array<() => void>,
  focus: [] as Array<() => void>,
  unlistened: 0,
};

vi.mock("./ipc", () => ({ isTauri: () => true }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    isMinimized: async () => win.minimized,
    isVisible: async () => win.visible,
    onResized: async (cb: () => void) => (win.resized.push(cb), () => void (win.unlistened += 1)),
    onFocusChanged: async (cb: () => void) => (win.focus.push(cb), () => void (win.unlistened += 1)),
  }),
}));

import { watchWindowHidden, windowStateConfig } from "./windowState";

const flush = () => new Promise((r) => setTimeout(r, 0));
const saved = windowStateConfig.pollMs;

describe("estado da janela (Tauri)", () => {
  beforeEach(() => {
    Object.assign(win, { minimized: false, visible: true, resized: [], focus: [], unlistened: 0 });
  });
  afterEach(() => {
    windowStateConfig.pollMs = saved;
  });

  it("minimizar e restaurar avisam pelo evento de redimensionamento, sem repetir estados", async () => {
    const seen: boolean[] = [];
    const stop = watchWindowHidden((h) => seen.push(h));
    await flush();
    await flush();
    expect(seen).toEqual([false]);
    win.minimized = true;
    win.resized.forEach((cb) => cb());
    await flush();
    win.focus.forEach((cb) => cb()); // o mesmo estado de novo: sem aviso repetido
    await flush();
    win.minimized = false;
    win.resized.forEach((cb) => cb());
    await flush();
    expect(seen).toEqual([false, true, false]);
    stop();
    expect(win.unlistened).toBe(2);
  });

  it("janela escondida (não minimizada) também conta como oculta; a verificação periódica pega", async () => {
    windowStateConfig.pollMs = 20;
    const seen: boolean[] = [];
    const stop = watchWindowHidden((h) => seen.push(h));
    await flush();
    win.visible = false; // sem evento
    await new Promise((r) => setTimeout(r, 60));
    expect(seen).toEqual([false, true]);
    stop();
  });

  it("depois de parar, nada mais é avisado", async () => {
    const seen: boolean[] = [];
    const stop = watchWindowHidden((h) => seen.push(h));
    await flush();
    stop();
    win.minimized = true;
    win.resized.forEach((cb) => cb());
    await flush();
    expect(seen).toEqual([false]);
  });
});
