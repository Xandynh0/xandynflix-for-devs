import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

type Props = {
  label: string;
  value: number;
  max: number;
  /** Texto lido por leitores de tela ("1:23 de 10:00", "80%"). */
  valueText: string;
  /** Passo das setas; PageUp/PageDown usam 6×. */
  step: number;
  /** Chamado ao soltar (e a cada tecla). */
  onCommit: (v: number) => void;
  /** Valor provisório enquanto arrasta (null = terminou). */
  onPreview?: (v: number | null) => void;
  /** Intervalos já carregados [início, fim] no mesmo eixo de `max`. */
  buffered?: [number, number][];
  /** Intervalos disponíveis sem conexão (cache em disco), mostrados numa faixa própria. */
  marks?: [number, number][];
  className?: string;
  disabled?: boolean;
  /** Mostra o valor sob o ponteiro (linha do tempo). */
  hoverText?: (v: number) => string;
};

/** Controle deslizante acessível (role=slider) com arrasto por ponteiro e teclado. */
export function Slider({ label, value, max, valueText, step, onCommit, onPreview, buffered, marks, className = "", disabled, hoverText }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const shown = drag ?? value;
  const pct = (v: number) => (max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0);

  const at = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return 0;
    return Math.max(0, Math.min(max, ((clientX - r.left) / r.width) * max));
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || max <= 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const v = at(e.clientX);
    setDrag(v);
    onPreview?.(v);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const v = at(e.clientX);
    setHover(v);
    if (drag === null) return;
    setDrag(v);
    onPreview?.(v);
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (drag === null) return;
    const v = at(e.clientX);
    setDrag(null);
    onPreview?.(null);
    onCommit(v);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const map: Record<string, number> = {
      ArrowRight: value + step,
      ArrowUp: value + step,
      ArrowLeft: value - step,
      ArrowDown: value - step,
      PageUp: value + step * 6,
      PageDown: value - step * 6,
      Home: 0,
      End: max,
    };
    if (!(e.key in map)) return;
    e.preventDefault();
    e.stopPropagation();
    onCommit(Math.max(0, Math.min(max, map[e.key])));
  };

  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(max * 100) / 100}
      aria-valuenow={Math.round(shown * 100) / 100}
      aria-valuetext={valueText}
      aria-disabled={disabled || undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        setDrag(null);
        onPreview?.(null);
      }}
      onPointerLeave={() => setHover(null)}
      onKeyDown={key}
      className={`group relative flex h-5 cursor-pointer touch-none items-center rounded-sm ${disabled ? "cursor-default opacity-50" : ""} ${className}`}
    >
      <div ref={track} className="relative h-1 w-full overflow-hidden rounded-full bg-fg/20 transition-fast group-hover:h-1.5">
        {buffered?.map(([s, e], i) => (
          <div key={i} className="absolute inset-y-0 bg-fg/30" style={{ left: `${pct(s)}%`, width: `${pct(e) - pct(s)}%` }} />
        ))}
        <div className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${pct(shown)}%` }} />
      </div>
      {marks && marks.length > 0 && (
        <div aria-hidden="true" data-testid="cached-marks" className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5">
          {marks.map(([s, e], i) => (
            <div key={i} data-mark="" className="absolute inset-y-0 rounded-full bg-success" style={{ left: `${pct(s)}%`, width: `${Math.max(0.3, pct(e) - pct(s))}%` }} />
          ))}
        </div>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg opacity-0 shadow-pop transition-fast group-hover:opacity-100 group-focus-visible:opacity-100"
        style={{ left: `${pct(shown)}%` }}
      />
      {hoverText && (hover !== null || drag !== null) && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-6 -translate-x-1/2 rounded-sm bg-surface-raised px-1.5 py-0.5 text-xs font-semibold tabular-nums text-fg shadow-pop"
          style={{ left: `${pct(drag ?? hover ?? 0)}%` }}
        >
          {hoverText(drag ?? hover ?? 0)}
        </div>
      )}
    </div>
  );
}
