import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Button } from "../../components/ui/Button";
import { CheckIcon } from "../../components/ui/icons";
import { Notice } from "../../components/ui/Surface";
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
      <h1 className="text-3xl font-extrabold tracking-[-0.03em]">Revisão</h1>
      <p className="mt-2 max-w-2xl text-sm text-fg-muted">
        Itens que a organização automática não classificou com segurança. Somente consulta: nada aqui altera a biblioteca ou o
        Drive.
      </p>

      {pending.isPending && <div className="skeleton mt-8 h-40 rounded-lg" aria-hidden="true" />}
      {pending.error && (
        <div className="mt-8 flex items-center gap-3">
          <Notice tone="danger">{toAppError(pending.error).message}</Notice>
          <Button size="sm" onClick={() => pending.refetch()}>
            Tentar novamente
          </Button>
        </div>
      )}

      {pending.data && items.length === 0 && (
        <div className="mt-10 flex items-start gap-3 text-sm" role="status">
          <CheckIcon className="mt-0.5 shrink-0 text-success" />
          <div>
            <p className="font-semibold">Tudo classificado.</p>
            <p className="mt-1 text-fg-muted">Nenhum item está pendente de revisão.</p>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <>
          <p className="mt-6 text-sm font-semibold" aria-live="polite">
            {plural(items.length, "item pendente", "itens pendentes")}
          </p>
          <div className="mt-6 max-w-4xl space-y-10">
            {CATEGORY_ORDER.filter((c) => items.some((i) => i.category === c)).map((c) => {
              const group = items.filter((i) => i.category === c);
              return (
                <section key={c} aria-labelledby={`cat-${c}`}>
                  <h2 id={`cat-${c}`} className="flex items-baseline gap-2 text-base font-bold">
                    {CATEGORY[c].title}
                    <span className="text-sm font-semibold text-fg-subtle tabular-nums">{group.length}</span>
                  </h2>
                  <p className="mt-0.5 text-sm text-fg-subtle">{CATEGORY[c].description}</p>
                  <ul className="mt-3">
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
  );
}

function PendingRow({ i }: { i: PendingItem }) {
  const reasons = i.reasons.map((r) => explain(r, i)).filter((x): x is string => !!x);
  const differs = i.title !== i.originalName && i.title !== i.originalName.replace(/\.[^.]+$/, "");
  return (
    <li className="border-t border-border py-3.5" data-pending-id={i.driveId}>
      <div className="flex items-baseline gap-3">
        <span className="w-20 shrink-0 text-xs font-semibold uppercase tracking-wider text-fg-subtle">{kindLabel(i.kind)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{i.title}</p>
          {differs && <p className="truncate text-xs text-fg-subtle">Nome original: {i.originalName}</p>}
          {i.location.length > 0 && (
            <p className="mt-0.5 truncate text-xs text-fg-subtle" aria-label="Localização">
              {i.location.join(" › ")}
            </p>
          )}
          <ul className="mt-1.5 space-y-0.5 text-sm text-fg-muted">
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className="rounded-sm bg-warning-soft px-1.5 py-px text-[11px] font-semibold text-warning">{BAND_LABEL[i.band]}</span>
          {i.openFolderId && (
            <Link
              to={`/estrutura?pasta=${encodeURIComponent(i.openFolderId)}`}
              className="text-xs font-semibold text-fg-muted underline-offset-4 hover:text-fg hover:underline"
            >
              Ver na estrutura do Drive
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}
