import type { HTMLAttributes } from "react";

/** Painel padrão (cartões, seções de configurações). */
export function Surface({ className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={`rounded-lg border border-border bg-surface shadow-card ${className}`} />;
}

export function Notice({
  tone = "warning",
  className = "",
  ...rest
}: HTMLAttributes<HTMLDivElement> & { tone?: "warning" | "danger" }) {
  const tones = {
    warning: "bg-warning-soft text-warning border-warning/25",
    danger: "bg-danger-soft text-danger border-danger/25",
  };
  return <div role="status" {...rest} className={`rounded-md border px-3.5 py-2.5 text-sm ${tones[tone]} ${className}`} />;
}
