/**
 * Barra de progresso (Etapa 6.3): trilho no tom da borda e preenchimento amarelo (accent =
 * progresso, como no player). Sem animação (respeita movimento reduzido por construção).
 * `label` dá o nome acessível; `valueText` o valor lido pelos leitores de tela.
 */
export function ProgressBar({
  value,
  label,
  valueText,
  className = "",
  size = "sm",
}: {
  /** 0..1 (valores fora disso são limitados). */
  value: number;
  label: string;
  valueText?: string;
  className?: string;
  size?: "xs" | "sm";
}) {
  const pct = Math.round(Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0)) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-valuetext={valueText ?? `${pct}%`}
      className={`relative w-full overflow-hidden bg-border ${size === "xs" ? "h-[3px]" : "h-1.5"} ${className}`}
    >
      <div className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${pct}%` }} />
    </div>
  );
}
