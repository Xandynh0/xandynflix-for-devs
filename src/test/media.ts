// Simulador de <video> para o jsdom (que não reproduz mídia). Mantém o estado básico do
// HTMLMediaElement e dispara os mesmos eventos que o Chromium nas transições usadas pelo player.
// O comportamento REAL é validado no WebView2; aqui só se testa a lógica da interface.

type State = {
  paused: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  defaultPlaybackRate: number;
  ended: boolean;
  error: { code: number } | null;
  src: string;
  /** play() pedido antes dos metadados: "playing" só sai depois deles (como no Chromium). */
  pendingPlaying: boolean;
};

const states = new WeakMap<HTMLMediaElement, State>();
export const mediaLog: string[] = [];
/** Se definido, play() rejeita (política de reprodução automática). */
export const mediaOptions = { rejectPlay: false };

function st(el: HTMLMediaElement): State {
  let s = states.get(el);
  if (!s) {
    s = { paused: true, currentTime: 0, duration: NaN, volume: 1, muted: false, playbackRate: 1, defaultPlaybackRate: 1, ended: false, error: null, src: "", pendingPlaying: false };
    states.set(el, s);
  }
  return s;
}

const fire = (el: HTMLMediaElement, type: string) => el.dispatchEvent(new Event(type));

export function installFakeMedia() {
  mediaLog.length = 0;
  mediaOptions.rejectPlay = false;
  const P = HTMLMediaElement.prototype;
  const prop = (name: keyof State, onSet?: (el: HTMLMediaElement, v: never) => void) =>
    Object.defineProperty(P, name, {
      configurable: true,
      get(this: HTMLMediaElement) {
        return st(this)[name];
      },
      set(this: HTMLMediaElement, v: never) {
        (st(this) as Record<string, unknown>)[name] = v;
        onSet?.(this, v);
      },
    });
  prop("paused");
  prop("duration");
  prop("ended");
  prop("error");
  prop("currentTime", (el) => {
    st(el).ended = false;
    fire(el, "seeking");
    fire(el, "timeupdate");
    fire(el, "seeked");
  });
  prop("volume", (el) => fire(el, "volumechange"));
  prop("muted", (el) => fire(el, "volumechange"));
  prop("playbackRate", (el) => fire(el, "ratechange"));
  prop("defaultPlaybackRate");
  Object.defineProperty(P, "buffered", {
    configurable: true,
    get() {
      return { length: 0, start: () => 0, end: () => 0 };
    },
  });
  Object.defineProperty(P, "readyState", { configurable: true, get: () => 4 });
  P.play = function (this: HTMLMediaElement) {
    mediaLog.push("play");
    if (mediaOptions.rejectPlay) return Promise.reject(new DOMException("bloqueado", "NotAllowedError"));
    const s = st(this);
    s.paused = false;
    s.ended = false;
    fire(this, "play");
    if (Number.isFinite(s.duration)) fire(this, "playing");
    else s.pendingPlaying = true;
    return Promise.resolve();
  };
  P.pause = function (this: HTMLMediaElement) {
    mediaLog.push("pause");
    const s = st(this);
    if (s.paused) return;
    s.paused = true;
    fire(this, "pause");
  };
  P.load = function (this: HTMLMediaElement) {
    const src = this.getAttribute("src") ?? "";
    mediaLog.push(src ? "load" : "unload");
    const s = st(this);
    s.src = src;
    s.paused = true;
    s.currentTime = 0;
    s.duration = NaN;
  };
}

/** Metadados carregados (como após o 1º trecho do proxy). */
export function loadMetadata(el: HTMLMediaElement, duration: number) {
  const s = st(el);
  s.duration = duration;
  fire(el, "loadedmetadata");
  fire(el, "durationchange");
  fire(el, "canplay");
  if (s.pendingPlaying && !s.paused) {
    s.pendingPlaying = false;
    fire(el, "playing");
  }
}

export function setTime(el: HTMLMediaElement, t: number) {
  st(el).currentTime = t;
  fire(el, "timeupdate");
}

export function emit(el: HTMLMediaElement, type: "waiting" | "playing" | "canplay") {
  fire(el, type);
}

export function finish(el: HTMLMediaElement) {
  const s = st(el);
  s.currentTime = s.duration;
  s.paused = true;
  s.ended = true;
  fire(el, "pause");
  fire(el, "ended");
}

export function fail(el: HTMLMediaElement, code: number) {
  st(el).error = { code };
  fire(el, "error");
}

export const mediaState = (el: HTMLMediaElement) => ({ ...st(el) });
