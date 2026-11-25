// Eventos de reprodução (Etapa 4.4) — SÓ em memória, sem persistência e sem consumidor nesta
// etapa. A Etapa 5 (histórico/progresso) poderá assinar com `onPlaybackEvent`.
//
// Conteúdo mínimo: identidade da aula/curso (ids do catálogo, necessários para a Etapa 5),
// posições em segundos e códigos de erro. Nunca: URL do vídeo, chave do proxy, tokens,
// títulos, nomes de arquivos ou mensagens do Drive.

export type ErrorCode =
  | "network"
  | "upstream_busy"
  | "offline_uncached"
  | "changed"
  | "auth"
  | "signed_out"
  | "forbidden"
  | "not_found"
  | "unsupported"
  | "internal";

type Base = {
  /** Instante (ms desde a época). */
  at: number;
  courseId: string;
  lessonId: string;
  /** Posição no vídeo, em segundos (1 casa). */
  positionS: number;
};

export type PlaybackEvent =
  | (Base & { type: "started"; durationS: number | null })
  | (Base & { type: "paused" })
  | (Base & { type: "resumed" })
  | (Base & { type: "seeked"; fromS: number; direction: "forward" | "backward" })
  | (Base & { type: "ended"; durationS: number | null })
  | (Base & { type: "error"; code: ErrorCode; recoverable: boolean; attempt: number })
  | (Base & { type: "recovered"; attempts: number })
  | (Base & { type: "closed" })
  | { type: "lesson_changed"; at: number; courseId: string; fromLessonId: string; toLessonId: string };

export type PlaybackEventType = PlaybackEvent["type"];

type Listener = (e: PlaybackEvent) => void;
const listeners = new Set<Listener>();

/** Assina os eventos. Devolve a função que cancela a assinatura. */
export function onPlaybackEvent(l: Listener): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function emitPlaybackEvent(e: PlaybackEvent): void {
  for (const l of [...listeners]) {
    try {
      l(e);
    } catch {
      // um assinante com defeito não pode derrubar o player
    }
  }
}

const KNOWN: ReadonlySet<string> = new Set<ErrorCode>([
  "network",
  "upstream_busy",
  "offline_uncached",
  "changed",
  "auth",
  "signed_out",
  "forbidden",
  "not_found",
  "unsupported",
  "internal",
]);

/** Normaliza qualquer código recebido para o conjunto fechado (sem texto livre nos eventos). */
export const toErrorCode = (code: string): ErrorCode => (KNOWN.has(code) ? (code as ErrorCode) : "internal");

export const pos = (s: number | undefined | null) => (Number.isFinite(s) ? Math.round((s as number) * 10) / 10 : 0);
