import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { EmptyState, ErrorState, Skeleton } from "../../components/ui/states";
import { PageHeader, Tag } from "../../components/ui/Surface";
import { api, toAppError, type PendingItem } from "../../lib/ipc";
import { plural } from "../catalog/labels";
import { BAND_LABEL, CATEGORY, CATEGORY_ORDER, explain, kindLabel } from "./explain";

export const pendingKey = ["catalog", "pending"] as const;
export const usePending = () => useQuery({ queryKey: pendingKey, queryFn: api.catalogPending, retry: false });

/** Itens que o classificador não organizou com segurança. Somente consulta. */
export function ReviewPage() {
  const pending = usePending();
  const items = pending.data ?? [];

  return (
    <div className="px-10 pb-16 pt-10 animate-fade-up">
      <div className="mx-auto max-w-6xl">
        <PageHeader
          eyebrow="Classificação"
          title="Revisão"
          description="Itens que a organização automática não classificou com segurança. Somente consulta: nada aqui altera a biblioteca ou o Drive."
        />

        {pending.isPending && (
          <div className="mt-8 space-y-2" aria-hidden="true">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        )}
        {pending.error && (
          <ErrorState
            className="mt-8"
            title="Não foi possível carregar as pendências."
            message={toAppError(pending.error).message}
            onRetry={() => pending.refetch()}
            retrying={pending.isFetching}
          />
        )}

        {pending.data && items.length === 0 && (
          <EmptyState className="mt-10" label="Revisão" title="Tudo classificado.">
            Nenhum item está pendente de revisão.
          </EmptyState>
        )}

        {items.length > 0 && (
          <>
            <p className="font-data mt-6 text-meta uppercase text-fg-subtle" aria-live="polite">
              {plural(items.length, "item pendente", "itens pendentes")}
            </p>
            <div className="mt-8 space-y-12">
              {CATEGORY_ORDER.filter((c) => items.some((i) => i.category === c)).map((c) => {
                const group = items.filter((i) => i.category === c);
                return (
                  <section key={c} aria-labelledby={`cat-${c}`}>
                    <h2 id={`cat-${c}`} className="flex items-baseline gap-3">
                      <span className="font-display text-section text-fg">{CATEGORY[c].title}</span>
                      <span className="font-data text-meta tabular-nums text-fg-subtle">{group.length}</span>
                    </h2>
                    <p className="mt-1 text-sm text-fg-muted">{CATEGORY[c].description}</p>
                    <ul className="mt-4 border-b border-border">
                      {group.map((i) => (
                        <PendingRow key={i.driveId} i={i} />
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function PendingRow({ i }: { i: PendingItem }) {
  const reasons = i.reasons.map((r) => explain(r, i)).filter((x): x is string => !!x);
  const differs = i.title !== i.originalName && i.title !== i.originalName.replace(/\.[^.]+$/, "");
  return (
    <li className="border-t border-border py-4" data-pending-id={i.driveId}>
      <div className="flex items-baseline gap-4">
        <span className="font-data w-20 shrink-0 text-micro uppercase text-fg-subtle">{kindLabel(i.kind)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-fg">{i.title}</p>
          {differs && <p className="font-data mt-0.5 truncate text-meta text-fg-subtle">Nome original: {i.originalName}</p>}
          {i.location.length > 0 && (
            <p className="font-data mt-0.5 truncate text-meta text-fg-subtle" aria-label="Localização">
              {i.location.join(" › ")}
            </p>
          )}
          <ul className="mt-2 space-y-0.5 text-sm text-fg-muted">
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <Tag tone="warning">{BAND_LABEL[i.band]}</Tag>
          {i.openFolderId && (
            <Link
              to={`/estrutura?pasta=${encodeURIComponent(i.openFolderId)}`}
              className="text-xs font-bold text-fg-muted underline-offset-4 transition-fast hover:text-fg hover:underline"
            >
              Ver na estrutura do Drive
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}
