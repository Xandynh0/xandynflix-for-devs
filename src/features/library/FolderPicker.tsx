import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Button, IconButton } from "../../components/ui/Button";
import { ChevronRightIcon, CloseIcon, FolderIcon, ShieldIcon } from "../../components/ui/icons";
import { EmptyState, ErrorState, Skeleton } from "../../components/ui/states";
import { Eyebrow, Notice } from "../../components/ui/Surface";
import { api, toAppError, type FolderEntry } from "../../lib/ipc";
import { useChooseRoot } from "./useLibrary";

type Crumb = { id: string | null; name: string };

/**
 * Navegador de pastas do Meu Drive (somente leitura). Mostra só pastas; a raiz do
 * Meu Drive não pode ser escolhida como biblioteca.
 */
export function FolderPicker({ onClose, currentRootName }: { onClose: () => void; currentRootName?: string | null }) {
  const [trail, setTrail] = useState<Crumb[]>([{ id: null, name: "Meu Drive" }]);
  const [confirming, setConfirming] = useState(false);
  const here = trail[trail.length - 1];
  const list = useQuery({ queryKey: ["browse", here.id], queryFn: () => api.browse(here.id) });
  const choose = useChooseRoot();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !choose.isPending && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, choose.isPending]);

  const open = (f: FolderEntry) => {
    setConfirming(false);
    setTrail((t) => [...t, { id: f.id, name: f.name }]);
  };
  const err = choose.error ? toAppError(choose.error) : null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-scrim p-6 animate-fade-up" onMouseDown={(e) => e.target === e.currentTarget && !choose.isPending && onClose()}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="picker-title"
        className="flex h-[min(640px,85vh)] w-full max-w-xl flex-col overflow-hidden border border-border border-t-[3px] border-t-brand bg-surface shadow-pop outline-none"
      >
        <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div>
            <Eyebrow>Meu Drive · somente leitura</Eyebrow>
            <h2 id="picker-title" className="font-display mt-2 text-section text-fg">
              Escolher pasta da biblioteca
            </h2>
          </div>
          <IconButton label="Fechar" size="sm" icon={<CloseIcon width={18} height={18} />} onClick={onClose} />
        </header>

        <nav aria-label="Caminho" className="font-data flex flex-wrap items-center gap-1 border-b border-border px-6 py-3 text-meta">
          {trail.map((c, i) => (
            <span key={`${c.id}-${i}`} className="flex items-center gap-1">
              {i > 0 && <ChevronRightIcon width={14} height={14} className="text-fg-subtle" />}
              <button
                className={`px-1 transition-fast ${i === trail.length - 1 ? "font-bold text-fg" : "text-fg-muted underline-offset-4 hover:text-fg hover:underline"}`}
                disabled={i === trail.length - 1}
                onClick={() => {
                  setConfirming(false);
                  setTrail((t) => t.slice(0, i + 1));
                }}
              >
                {c.name}
              </button>
            </span>
          ))}
        </nav>

        {confirming ? (
          <div className="flex-1 overflow-y-auto px-6 py-6">
            <h3 className="font-display text-section text-fg">Usar “{here.name}” como biblioteca?</h3>
            <ul className="mt-4 space-y-3 text-sm text-fg-muted">
              <li className="flex gap-2.5">
                <ShieldIcon className="mt-0.5 shrink-0 text-success" width={18} height={18} />O app só lê: nada será alterado,
                movido ou compartilhado no seu Drive.
              </li>
              <li className="flex gap-2.5">
                <FolderIcon className="mt-0.5 shrink-0 text-fg-subtle" width={18} height={18} />A sincronização lê apenas nomes e
                informações dos arquivos — nenhum vídeo é baixado.
              </li>
              {currentRootName && currentRootName !== here.name && (
                <li className="flex gap-2.5">
                  <FolderIcon className="mt-0.5 shrink-0 text-warning" width={18} height={18} />A biblioteca atual “{currentRootName}”
                  será desativada; os dados dela ficam guardados e podem ser recuperados.
                </li>
              )}
            </ul>
            {err && (
              <Notice tone="danger" className="mt-5">
                {err.message}
              </Notice>
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-3 py-2" aria-busy={list.isPending}>
            {list.isPending && Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="mx-3 my-2 h-9" />)}
            {list.error && (
              <ErrorState
                className="mx-3 my-4"
                title="Não foi possível abrir esta pasta."
                message={toAppError(list.error).message}
                onRetry={() => list.refetch()}
                retrying={list.isFetching}
              />
            )}
            {list.data?.length === 0 && (
              <EmptyState className="mx-3 my-4" label="Pasta" title="Nenhuma subpasta aqui.">
                Se os cursos estão nesta pasta, use o botão abaixo.
              </EmptyState>
            )}
            <ul>
              {list.data?.map((f) => (
                <li key={f.id}>
                  <button
                    className="group flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm text-fg transition-fast hover:bg-surface-raised"
                    onClick={() => open(f)}
                  >
                    <FolderIcon className="shrink-0 text-fg-subtle group-hover:text-accent" />
                    <span className="flex-1 truncate">{f.name}</span>
                    <ChevronRightIcon width={16} height={16} className="text-fg-subtle opacity-0 group-hover:opacity-100" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <footer className="flex items-center justify-between gap-3 border-t border-border px-6 py-4">
          <p className="min-w-0 truncate text-sm text-fg-muted">
            {here.id ? (
              <>
                Pasta atual: <span className="font-bold text-fg">{here.name}</span>
              </>
            ) : (
              "Abra a pasta que contém seus cursos."
            )}
          </p>
          <div className="flex shrink-0 gap-2">
            {confirming ? (
              <>
                <Button variant="ghost" onClick={() => setConfirming(false)} disabled={choose.isPending}>
                  Voltar
                </Button>
                <Button variant="primary" loading={choose.isPending} onClick={() => here.id && choose.mutate(here.id, { onSuccess: onClose })}>
                  Usar e sincronizar
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={onClose}>
                  Cancelar
                </Button>
                <Button variant="primary" disabled={!here.id} onClick={() => setConfirming(true)}>
                  Usar esta pasta
                </Button>
              </>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
