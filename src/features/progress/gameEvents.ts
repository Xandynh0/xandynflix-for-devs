// Avisos de gamificação vindos dos pulsos do player (Etapa 6.4). Só em memória.
import type { PulseOutcome } from "../../lib/ipc";

type Listener = (o: PulseOutcome) => void;
const listeners = new Set<Listener>();

export function onGameOutcome(l: Listener): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function emitGameOutcome(o: PulseOutcome): void {
  if (!o.events.length) return;
  for (const l of [...listeners]) {
    try {
      l(o);
    } catch {
      // um assinante com defeito não derruba o player
    }
  }
}
