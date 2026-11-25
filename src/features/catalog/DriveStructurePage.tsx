import { useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import { FolderIcon } from "../../components/ui/icons";
import { Notice } from "../../components/ui/Surface";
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
    <div className="px-10 pb-16 pt-8 animate-fade-up">
      <Link to="/" className="text-sm font-semibold text-fg-subtle transition-fast hover:text-fg">
        ← Biblioteca
      </Link>
      <h1 className="mt-6 text-3xl font-extrabold tracking-[-0.03em]">Estrutura do Drive</h1>
      <p className="mt-2 max-w-2xl text-sm text-fg-muted">
        Pastas e arquivos com os nomes originais, como estavam na última sincronização. Somente leitura: nada aqui altera o
        Drive.
      </p>

      {listing.isPending && <div className="skeleton mt-6 h-48 rounded-lg" aria-hidden="true" />}
      {listing.error && (
        <Notice tone="danger" className="mt-6">
          {toAppError(listing.error).message}
        </Notice>
      )}
      {listing.data && (
        <>
          <nav aria-label="Caminho no Drive" className="mt-6 flex flex-wrap items-center gap-1 text-sm">
            {[...listing.data.ancestors, listing.data.folder].map((a, i, arr) => {
              const last = i === arr.length - 1;
              return (
                <span key={a.driveId} className="flex items-center gap-1">
                  {i > 0 && <span className="text-fg-subtle">/</span>}
                  {last ? (
                    <span className="font-semibold text-fg" aria-current="location">
                      {a.name}
                    </span>
                  ) : (
                    <button className="text-fg-muted transition-fast hover:text-fg" onClick={() => go(a.driveId, i === 0)}>
                      {a.name}
                    </button>
                  )}
                </span>
              );
            })}
          </nav>
          {listing.data.entries.length === 0 && <p className="mt-6 text-sm text-fg-subtle">Pasta vazia.</p>}
          <ul className="mt-4 max-w-4xl">
            {listing.data.entries.map((e) => (
              <Row key={e.driveId} e={e} open={() => go(e.driveId, false)} />
            ))}
          </ul>
        </>
      )}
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
      {folder ? <FolderIcon width={18} height={18} className="shrink-0 text-fg-subtle" /> : <span className="w-[18px] shrink-0 text-center text-[10px] font-bold uppercase text-fg-subtle">{e.kind === "video" ? "▶" : "•"}</span>}
      <span className="min-w-0 flex-1 truncate">{e.name}</span>
      <span className="shrink-0 text-xs tabular-nums text-fg-subtle">{meta}</span>
    </>
  );
  return (
    <li className="border-b border-border/60">
      {folder ? (
        <button onClick={open} className="flex w-full items-center gap-3 py-2.5 text-left text-sm transition-fast hover:text-fg">
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-3 py-2.5 text-sm text-fg-muted">{body}</div>
      )}
    </li>
  );
}
