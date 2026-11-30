import type { HTMLAttributes, ReactNode } from "react";

/** Painel padrão (seções de configurações, cartões de conteúdo): borda fina, sem sombra. */
export function Surface({ className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={`rounded-md border border-border bg-surface ${className}`} />;
}

type Tone = "info" | "success" | "warning" | "danger";

const tones: Record<Tone, string> = {
  info: "border-fg-subtle bg-surface-raised text-fg-muted",
  success: "border-success bg-surface text-fg-muted",
  warning: "border-warning bg-warning-soft text-warning",
  danger: "border-danger bg-danger-soft text-danger",
};

/**
 * Aviso em linha: barra de 3 px na cor do tom + fundo suave. `role="status"` por padrão
 * (mensagens de erro que exigem atenção imediata podem passar `role="alert"`).
 */
export function Notice({ tone = "warning", className = "", ...rest }: HTMLAttributes<HTMLDivElement> & { tone?: Tone }) {
  return <div role="status" {...rest} className={`border-l-[3px] px-4 py-2.5 text-sm ${tones[tone]} ${className}`} />;
}

/** Rótulo curto em mono e maiúsculas, acima de títulos ("BIBLIOTECA", "CURSO 12"). */
export function Eyebrow({ children, index, className = "" }: { children: ReactNode; index?: ReactNode; className?: string }) {
  return (
    <p className={`font-data flex items-center gap-2 text-micro uppercase text-fg-subtle ${className}`}>
      {index != null && <span className="text-accent">{index}</span>}
      {index != null && <span aria-hidden="true" className="h-px w-4 bg-border-strong" />}
      <span>{children}</span>
    </p>
  );
}

type TagTone = "neutral" | "accent" | "brand" | "warning" | "success";
const tagTones: Record<TagTone, string> = {
  neutral: "border border-border-strong text-fg-muted",
  accent: "bg-accent text-accent-fg",
  brand: "bg-brand text-brand-fg",
  warning: "border border-warning/60 text-warning",
  success: "border border-success/60 text-success",
};

/** Selo pequeno (marcadores de aula, tipos de material, contadores). */
export function Tag({ children, tone = "neutral", className = "" }: { children: ReactNode; tone?: TagTone; className?: string }) {
  return (
    <span className={`font-data inline-flex h-5 shrink-0 items-center whitespace-nowrap px-1.5 text-micro font-semibold uppercase leading-none tracking-[0.08em] ${tagTones[tone]} ${className}`}>
      {children}
    </span>
  );
}

/** Cabeçalho de página: rótulo, título largo (Archivo expandida), descrição e ações, com fio na base. */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className = "",
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`flex flex-wrap items-end justify-between gap-x-8 gap-y-5 border-b border-border pb-6 ${className}`}>
      <div className="min-w-0 max-w-3xl">
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <h1 className="font-display mt-3 text-title text-fg [overflow-wrap:anywhere]">{title}</h1>
        {description && <p className="mt-3 max-w-2xl text-body text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

/** Número de destaque com rótulo (métricas da biblioteca, progresso da sincronização). */
export function Stat({ label, value, size = "md" }: { label: ReactNode; value: ReactNode; size?: "md" | "lg" }) {
  return (
    <div className="min-w-0">
      <dt className="font-data text-micro uppercase text-fg-subtle">{label}</dt>
      <dd className={`mt-1.5 truncate font-display tabular-nums text-fg ${size === "lg" ? "text-display-lg" : "text-section"}`}>{value}</dd>
    </div>
  );
}
