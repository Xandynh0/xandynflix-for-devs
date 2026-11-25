import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Spinner } from "./Spinner";

/**
 * Botões do XandynFlix — cantos retos, peso alto, sem sombra difusa.
 *   primary   azul elétrico (bloco de marca); no hover ganha a barra amarela de assinatura na base.
 *   accent    amarelo ácido — reservado à AÇÃO PRINCIPAL de uma tela (ex.: assistir/continuar).
 *   secondary contorno forte, fundo transparente.
 *   ghost     só texto; para ações de apoio.
 *   danger    contorno e texto vermelhos; enche ao passar o mouse.
 */
type Variant = "primary" | "accent" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-brand text-brand-fg hover:bg-brand-hover hover:shadow-bar",
  accent: "bg-accent text-accent-fg hover:bg-accent-hover",
  secondary: "border border-border-strong text-fg hover:border-fg hover:bg-surface-hover",
  ghost: "text-fg-muted hover:bg-surface-raised hover:text-fg",
  danger: "border border-danger/60 text-danger hover:border-danger hover:bg-danger-soft",
};

// Desativado: cada variante tem um estado próprio, sem opacidade (amarelo ou azul translúcidos
// sobre o marinho viram tons sujos). Carregando NÃO usa este estado: mantém a cor da variante.
const disabledLook: Record<Variant, string> = {
  primary: "bg-surface-raised text-fg-subtle",
  accent: "bg-surface-raised text-fg-subtle",
  secondary: "border border-border text-fg-subtle",
  ghost: "text-fg-subtle",
  danger: "border border-border text-fg-subtle",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] gap-1.5",
  md: "h-10 px-4 text-sm gap-2",
  lg: "h-12 px-6 text-[15px] gap-2.5",
};

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({ variant = "secondary", size = "md", loading, icon, className = "", children, disabled, ...rest }: Props) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center rounded-md font-bold tracking-[-0.005em] whitespace-nowrap transition-fast active:translate-y-px disabled:pointer-events-none ${
        disabled && !loading ? disabledLook[variant] : variants[variant]
      } ${loading ? "cursor-progress" : ""} ${sizes[size]} ${className}`}
    >
      {loading ? <Spinner className="size-4" /> : icon}
      {children}
    </button>
  );
}

/** Botão só de ícone. O nome acessível (`label`) é obrigatório e vira também a dica (title). */
export function IconButton({
  label,
  icon,
  size = "md",
  variant = "ghost",
  className = "",
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { label: string; icon: ReactNode; size?: "sm" | "md"; variant?: "ghost" | "secondary" }) {
  const box = size === "sm" ? "size-8" : "size-10";
  const look = variant === "secondary" ? "border border-border-strong text-fg hover:border-fg hover:bg-surface-hover" : "text-fg-subtle hover:bg-surface-raised hover:text-fg";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={`grid shrink-0 place-items-center rounded-md transition-fast active:translate-y-px disabled:pointer-events-none disabled:opacity-45 ${box} ${look} ${className}`}
    >
      {icon}
    </button>
  );
}
