import type { ReactNode } from "react";
import { Button } from "./Button";
import { AlertIcon } from "./icons";

/**
 * Estado vazio: rótulo em mono, título, explicação e ação opcional.
 * Fio vertical à esquerda (neutro) — ancora o bloco sem desenhar uma "caixa".
 */
export function EmptyState({
  label = "Vazio",
  title,
  children,
  action,
  className = "",
}: {
  label?: string;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div role="status" className={`max-w-xl border-l-2 border-border-strong py-1 pl-5 ${className}`}>
      <p className="font-data text-micro uppercase text-fg-subtle">{label}</p>
      <p className="font-display mt-2 text-section text-fg">{title}</p>
      {children && <div className="mt-2 text-sm text-fg-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Estado de erro: mensagem do backend e, se houver, "Tentar novamente". */
export function ErrorState({
  title = "Não foi possível carregar.",
  message,
  onRetry,
  retrying,
  className = "",
}: {
  title?: ReactNode;
  message: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  return (
    <div role="alert" className={`flex max-w-xl gap-4 border-l-2 border-danger py-1 pl-5 ${className}`}>
      <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-danger" />
      <div className="min-w-0">
        <p className="font-bold text-fg">{title}</p>
        <p className="mt-1 text-sm text-fg-muted [overflow-wrap:anywhere]">{message}</p>
        {onRetry && (
          <Button size="sm" className="mt-3" loading={retrying} onClick={onRetry}>
            Tentar novamente
          </Button>
        )}
      </div>
    </div>
  );
}

/** Bloco de carregamento (esqueleto). Decorativo: a página informa o carregamento por outros meios. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton ${className}`} />;
}
