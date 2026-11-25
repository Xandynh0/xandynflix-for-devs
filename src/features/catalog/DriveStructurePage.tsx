import { useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeftIcon, ChevronRightIcon, FolderIcon } from "../../components/ui/icons";
import { EmptyState, ErrorState, Skeleton } from "../../components/ui/states";
import { PageHeader } from "../../components/ui/Surface";
import { formatBytes, formatDuration } from "../../lib/format";
import { toAppError, type DriveEntry } from "../../lib/ipc";
import { plural } from "./labels";
import { useDriveStructure } from "./useCatalog";

/** Estrutura ORIGINAL do Drive (espelho local, somente leitura) — para conferência e diagnóstico. */
export function DriveStructurePage() {
  const [params, setParams] = useSearchParams();
  const folderId = params.get("pasta");
  const listing = useDriveStructure(folderId);
  // Corpo em bloco: no Chromium atual scrollTo() devolve uma Promise, que o React
  // trataria como função de limpeza do efeito.
  useEffect(() => {
    void document.querySelector("main")?.scrollTo?.({ top: 0 });
  }, [folderId]);
  const go = (id: string | null, isRoot: boolean) => setParams(isRoot || !id ? {} : { pasta: id });

  return (
    <div className="px-10 pb-16 pt-6 animate-fade-up">
      <div className="mx-auto max-w-6xl">
        <Link
          to="/"
          className="-ml-3 inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-bold text-fg-muted transition-fast hover:bg-surface-raised hover:text-fg"
        >
          <ArrowLeftIcon width={16} height={16} />
          Voltar à biblioteca
        </Link>
        <PageHeader
          className="mt-4"
          eyebrow="Diagnóstico · somente leitura"
          title="Estrutura do Drive"
          description="Pastas e arquivos com os nomes originais, como estavam na última sincronização. Somente leitura: nada aqui altera o Drive."
        />

        {listing.isPending && (
          <div className="mt-6 space-y-2" aria-hidden="true">
            <Skeleton className="h-5 w-72" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        )}
        {listing.error && (
          <ErrorState
            className="mt-6"
            title="Não foi possível abrir a pasta."
            message={toAppError(listing.error).message}
            onRetry={() => listing.refetch()}
            retrying={listing.isFetching}
          />
        )}
        {listing.data && (
          <>
            <nav aria-label="Caminho no Drive" className="font-data mt-6 flex flex-wrap items-center gap-1 text-meta">
              {[...listing.data.ancestors, listing.data.folder].map((a, i, arr) => {
                const last = i === arr.length - 1;
                return (
                  <span key={a.driveId} className="flex items-center gap-1">
                    {i > 0 && <ChevronRightIcon width={14} height={14} className="text-fg-subtle" />}
                    {last ? (
                      <span className="font-bold text-fg" aria-current="location">
                        {a.name}
                      </span>
                    ) : (
                      <button className="text-fg-muted underline-offset-4 transition-fast hover:text-fg hover:underline" onClick={() => go(a.driveId, i === 0)}>
                        {a.name}
                      </button>
                    )}
                  </span>
                );
              })}
            </nav>
            {listing.data.entries.length === 0 && (
              <EmptyState className="mt-6" label="Pasta" title="Pasta vazia.">
                Nenhum item nesta pasta na última sincronização.
              </EmptyState>
            )}
            <ul className="mt-4 border-b border-border">
              {listing.data.entries.map((e) => (
                <Row key={e.driveId} e={e} open={() => go(e.driveId, false)} />
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ e, open }: { e: DriveEntry; open: () => void }) {
  const folder = e.kind === "folder";
  const meta = folder
    ? plural(e.children, "item", "itens")
    : [e.durationMs ? formatDuration(e.durationMs) : null, e.size ? formatBytes(e.size) : null].filter(Boolean).join(" · ");
  const body = (
    <>
      {folder ? (
        <FolderIcon width={18} height={18} className="shrink-0 text-fg-subtle transition-fast group-hover:text-accent" />
      ) : (
        <span className="font-data w-[18px] shrink-0 text-center text-micro uppercase text-fg-subtle">{e.kind === "video" ? "▶" : "•"}</span>
      )}
      <span className="min-w-0 flex-1 truncate">{e.name}</span>
      <span className="font-data shrink-0 text-meta tabular-nums text-fg-subtle">{meta}</span>
    </>
  );
  return (
    <li className="border-t border-border">
      {folder ? (
        <button onClick={open} className="group flex w-full items-center gap-3 px-3 py-3 text-left text-sm text-fg transition-fast hover:bg-surface-raised">
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-3 px-3 py-3 text-sm text-fg-muted">{body}</div>
      )}
    </li>
  );
}
