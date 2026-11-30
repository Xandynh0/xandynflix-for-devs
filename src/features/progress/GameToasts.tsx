import { useEffect, useRef, useState } from "react";
import { CloseIcon } from "../../components/ui/icons";
import { onGameOutcome } from "./gameEvents";
import { eventMessages } from "./gamification";

/** Tempo de exibição de cada aviso (os testes reduzem). */
export const toastConfig = { ms: 6000 };

/**
 * Avisos no player quando um pulso desbloqueia algo (aula/módulo/curso concluído, meta do dia,
 * conquista). Região "status" educada (não interrompe o leitor de tela), botão para dispensar,
 * só a entrada padrão (anulada com movimento reduzido). No máximo 4 avisos ao mesmo tempo.
 */
export function GameToasts() {
  const [items, setItems] = useState<{ id: number; text: string }[]>([]);
  const next = useRef(1);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const off = onGameOutcome((o) => {
      const msgs = eventMessages(o);
      if (!msgs.length) return;
      const added = msgs.map((text) => ({ id: next.current++, text }));
      setItems((xs) => [...xs, ...added].slice(-4));
      for (const a of added) {
        const t = setTimeout(() => {
          timers.current.delete(t);
          setItems((xs) => xs.filter((x) => x.id !== a.id));
        }, toastConfig.ms);
        timers.current.add(t);
      }
    });
    const pending = timers.current;
    return () => {
      off();
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, []);

  return (
    <div role="status" aria-live="polite" aria-label="Avisos de progresso" className="pointer-events-none fixed bottom-24 right-6 z-[60] flex w-80 flex-col gap-2">
      {items.map((t) => (
        <div key={t.id} className="animate-fade-up pointer-events-auto flex items-start gap-3 border border-border border-l-[3px] border-l-accent bg-surface px-4 py-3 shadow-pop">
          <p className="min-w-0 flex-1 text-sm font-bold text-fg">{t.text}</p>
          <button
            type="button"
            aria-label="Dispensar aviso"
            onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}
            className="grid size-6 shrink-0 place-items-center text-fg-subtle transition-fast hover:text-fg"
          >
            <CloseIcon width={14} height={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
