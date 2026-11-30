// Reporter de progresso (Etapa 6.2). O player NÃO calcula tempo, XP nem conclusão: ele só
// informa ao backend o estado REAL da reprodução, em pulsos:
// - a cada `pulseConfig.intervalMs` (15 s) enquanto o vídeo toca de verdade;
// - a cada mudança de estado (começou a tocar, pausou, carregando, erro/recuperação, janela
//   oculta/minimizada, fim do vídeo);
// - a cada salto (avanço/retrocesso), fechando o trecho tocado ANTES do salto — assim um trecho
//   reportado nunca contém um salto;
// - ao fechar a aula (trocar de aula, voltar, sair do player).
// O horário é sempre o do backend; daqui vão só posição, duração, trecho tocado e o fuso.
// Fechamento abrupto do app perde no máximo o último intervalo (≤ 15 s): o backend só credita
// tempo entre dois pulsos recebidos.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, type RefObject } from "react";
import { emitGameOutcome } from "../progress/gameEvents";
import { watchWindowHidden } from "../../lib/windowState";
import { api, tzOffsetMin, type PulseDto, type PulseOutcome } from "../../lib/ipc";

/** Intervalo dos pulsos enquanto toca (os testes reduzem). */
export const pulseConfig = { intervalMs: 15_000 };

type Send = (p: PulseDto) => Promise<PulseOutcome>;

type Options = {
  courseId: string;
  lessonId: string;
  send?: Send;
  onOutcome?: (o: PulseOutcome) => void;
  sessionId?: string;
};

const finite = (x: number | null | undefined): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);

export function newSessionId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Máquina de pulsos de UMA sessão (uma abertura de aula). Sem DOM: os testes a dirigem
 * diretamente. Os pulsos são enviados em fila, na ordem da sequência.
 */
export class PulseReporter {
  readonly sessionId: string;
  private seq = 0;
  private active = false;
  /** Início do trecho tocado desde o último pulso (válido só enquanto `active`). */
  private segStart = 0;
  private queue: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(private readonly o: Options) {
    this.sessionId = o.sessionId ?? newSessionId();
  }

  get isActive(): boolean {
    return this.active;
  }

  get isStopped(): boolean {
    return this.stopped;
  }

  /** Estado efetivo da reprodução. Só envia pulso quando ele muda. */
  set(active: boolean, positionS: number, durationS: number | null): void {
    if (active !== this.active) this.pulse(active, positionS, durationS);
  }

  /** Pulso periódico: só enquanto toca (parado, não há tempo a creditar). */
  tick(positionS: number, durationS: number | null): void {
    if (this.active) this.pulse(true, positionS, durationS);
  }

  /** Salto de `fromS` para `toS`: fecha o trecho em `fromS` e recomeça em `toS`. */
  seek(fromS: number, toS: number, durationS: number | null): void {
    if (this.active) this.pulse(true, fromS, durationS);
    this.segStart = finite(toS);
  }

  /** Fim da sessão. Se ainda tocava, o último trecho é enviado como "parado". */
  close(positionS: number, durationS: number | null): void {
    if (this.stopped) return;
    if (this.active) this.pulse(false, positionS, durationS);
    this.stopped = true;
  }

  /** Aguarda os pulsos em fila (testes). */
  flushed(): Promise<void> {
    return this.queue;
  }

  private pulse(playing: boolean, positionS: number, durationS: number | null): void {
    if (this.stopped) return;
    const position = finite(positionS);
    const played: [number, number] | null = this.active && position > this.segStart ? [this.segStart, position] : null;
    this.active = playing;
    this.segStart = position;
    this.seq += 1;
    const dto: PulseDto = {
      sessionId: this.sessionId,
      seq: this.seq,
      courseId: this.o.courseId,
      lessonId: this.o.lessonId,
      playing,
      positionS: Math.round(position * 1000) / 1000,
      durationS: finite(durationS) || null,
      played,
      tzOffsetMin: tzOffsetMin(),
    };
    const send = this.o.send ?? api.progressPulse;
    this.queue = this.queue
      .then(() => send(dto))
      .then(
        (out) => this.o.onOutcome?.(out),
        (e: unknown) => {
          // Aula/sessão recusada pelo backend (ou sem biblioteca): para de reportar esta sessão.
          // Outras falhas (gravação) não derrubam o player; o próximo pulso tenta de novo.
          const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "";
          if (code === "invalid" || code === "no_root") this.stopped = true;
        },
      );
  }
}

const durationOf = (v: HTMLVideoElement): number | null => (Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null);

/**
 * Liga o reporter ao `<video>` do player. `blocked` = erro na tela ou recuperação em curso.
 * "Tocando de verdade" = o elemento disparou `playing` e não está pausado, terminado,
 * esperando dados (`waiting`), com erro ou bloqueado, E a janela está visível (minimizada ou oculta
 * não conta — no app, pelo estado da janela do Tauri; visível sem foco conta).
 */
export function usePulseReporter(video: RefObject<HTMLVideoElement | null>, courseId: string, lessonId: string, blocked: boolean): void {
  const qc = useQueryClient();
  const blockedRef = useRef(blocked);
  const refresh = useRef<() => void>(() => undefined);
  blockedRef.current = blocked;

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const reporter = new PulseReporter({
      courseId,
      lessonId,
      onOutcome: (out) => {
        if (!out.events.length) return;
        emitGameOutcome(out);
        void qc.invalidateQueries({ queryKey: ["progress"] });
      },
    });
    let flowing = false; // `playing` recebido e nenhum `waiting`/pausa/fim/erro depois
    let lastPos = finite(v.currentTime);
    let windowHidden = document.visibilityState === "hidden"; // minimizada/oculta (watchWindowHidden)

    const position = () => (v.seeking ? lastPos : finite(v.currentTime));
    const isActive = () =>
      flowing && !v.paused && !v.ended && !v.error && !blockedRef.current && !!v.getAttribute("src") && !windowHidden;
    const update = () => reporter.set(isActive(), position(), durationOf(v));
    refresh.current = update;

    const onPlaying = () => {
      flowing = true;
      update();
    };
    const onStop = () => {
      flowing = false;
      update();
    };
    const onSeeking = () => {
      reporter.seek(lastPos, finite(v.currentTime), durationOf(v));
      lastPos = finite(v.currentTime);
    };
    const onTime = () => {
      if (!v.seeking) lastPos = finite(v.currentTime);
    };
    // Fechamento da janela/recarga: último pulso (melhor esforço; pode não chegar).
    const onPageHide = () => reporter.close(lastPos, durationOf(v));

    v.addEventListener("playing", onPlaying);
    for (const t of ["waiting", "pause", "ended", "error", "emptied"]) v.addEventListener(t, onStop);
    v.addEventListener("seeking", onSeeking);
    v.addEventListener("timeupdate", onTime);
    const stopWatching = watchWindowHidden((hidden) => {
      windowHidden = hidden;
      update();
    });
    window.addEventListener("pagehide", onPageHide);
    const timer = setInterval(() => reporter.tick(position(), durationOf(v)), pulseConfig.intervalMs);

    return () => {
      clearInterval(timer);
      v.removeEventListener("playing", onPlaying);
      for (const t of ["waiting", "pause", "ended", "error", "emptied"]) v.removeEventListener(t, onStop);
      v.removeEventListener("seeking", onSeeking);
      v.removeEventListener("timeupdate", onTime);
      stopWatching();
      window.removeEventListener("pagehide", onPageHide);
      refresh.current = () => undefined;
      reporter.close(lastPos, durationOf(v));
      // Depois do último pulso gravado: a tela seguinte (curso, biblioteca) lê o estado final.
      void reporter.flushed().then(() => qc.invalidateQueries({ queryKey: ["progress"] }));
    };
  }, [video, courseId, lessonId, qc]);

  // Erro/recuperação mudou: reavalia o estado efetivo.
  useEffect(() => refresh.current(), [blocked]);
}
