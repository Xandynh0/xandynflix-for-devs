import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { AlertIcon, DriveIcon, FolderIcon, RefreshIcon } from "../../components/ui/icons";
import { Notice } from "../../components/ui/Surface";
import { formatBytes, formatDuration, formatNumber, formatRelative } from "../../lib/format";
import { toAppError } from "../../lib/ipc";
import { useAuthStatus } from "../auth/useAuth";
import { FolderPicker } from "../library/FolderPicker";
import { SyncProgressView, SyncResultView } from "../library/SyncPanel";
import { useLastResult, useLibrary, useLibraryFolders, useStartSync } from "../library/useLibrary";

export function HomePage() {
  const { data: auth } = useAuthStatus();
  const lib = useLibrary();
  const [picking, setPicking] = useState(false);
  const firstName = auth?.state === "signed_in" ? auth.account.name?.split(" ")[0] : null;
  const offline = auth?.state === "signed_in" && auth.offline;

  if (lib.isPending) return <div className="skeleton m-10 h-48 rounded-lg" aria-hidden="true" />;
  if (lib.error) return <Notice tone="danger" className="m-10">{toAppError(lib.error).message}</Notice>;
  const root = lib.data.root;

  return (
    <div className="animate-fade-up">
      {root ? (
        <LibraryHome onChangeFolder={() => setPicking(true)} offline={offline} />
      ) : (
        <section className="relative overflow-hidden border-b border-border bg-hero px-10 pb-14 pt-14">
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-fg-subtle">{firstName ? `Olá, ${firstName}` : "Bem-vindo"}</p>
          <h1 className="mt-3 max-w-2xl text-4xl font-extrabold leading-tight tracking-[-0.03em]">Escolha a pasta da sua biblioteca.</h1>
          <p className="mt-3 max-w-xl text-base text-fg-muted">
            Selecione a pasta do Google Drive que contém seus cursos. O app lê a estrutura e os nomes dos arquivos — nada é
            baixado nem alterado.
          </p>
          <Button variant="primary" size="lg" className="mt-8" icon={<DriveIcon />} disabled={offline} onClick={() => setPicking(true)}>
            Escolher pasta no Drive
          </Button>
          {offline && <p className="mt-3 text-sm text-warning">Conecte-se à internet para escolher a pasta.</p>}
        </section>
      )}
      {picking && <FolderPicker onClose={() => setPicking(false)} currentRootName={root?.name} />}
    </div>
  );
}

function LibraryHome({ onChangeFolder, offline }: { onChangeFolder: () => void; offline: boolean }) {
  const lib = useLibrary();
  const view = lib.data!;
  const root = view.root!;
  const result = useLastResult().data;
  const synced = !!view.state.lastSuccessAt;
  const folders = useLibraryFolders(synced);
  const start = useStartSync();
  const running = view.running;
  const t = view.totals;
  const startErr = start.error ? toAppError(start.error) : null;

  return (
    <>
      <section className="relative overflow-hidden border-b border-border bg-hero px-10 pb-10 pt-12">
        <p className="text-sm font-semibold uppercase tracking-[0.14em] text-fg-subtle">Biblioteca</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <h1 className="truncate text-4xl font-extrabold tracking-[-0.03em]">{root.name}</h1>
            <p className="mt-2 text-sm text-fg-muted">
              {synced && t
                ? `${formatNumber(folders.data?.length ?? 0)} pastas com vídeos · ${formatNumber(t.videos)} vídeos · ${formatDuration(t.durationMs)} · ${formatBytes(t.bytes)}`
                : "Ainda não sincronizada."}
            </p>
            <p className="mt-1 text-xs text-fg-subtle">Última sincronização: {formatRelative(view.state.lastSuccessAt)}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onChangeFolder} disabled={!!running || offline}>
              Trocar pasta
            </Button>
            <Button
              variant="primary"
              icon={<RefreshIcon />}
              loading={start.isPending}
              disabled={!!running || offline}
              onClick={() => start.mutate("incremental")}
            >
              Sincronizar agora
            </Button>
          </div>
        </div>
        {!root.available && (
          <Notice tone="danger" className="mt-6 flex items-center gap-2">
            <AlertIcon width={18} height={18} />A pasta não está acessível no Drive (excluída, na lixeira ou sem permissão). O catálogo
            salvo continua disponível.
          </Notice>
        )}
      </section>

      <div className="space-y-4 px-10 pt-8 empty:hidden">
        {running && <SyncProgressView p={running} />}
        {!running && result && <SyncResultView result={result} />}
        {startErr && <Notice tone="danger">{startErr.message}</Notice>}
      </div>

      <section className="px-10 pb-12 pt-8" aria-label="Pastas com vídeos">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-bold tracking-[-0.01em]">Pastas com vídeos</h2>
          <p className="text-xs text-fg-subtle">Estrutura do Drive · a organização em cursos vem na próxima etapa</p>
        </div>
        {!synced && !running && <p className="mt-4 text-sm text-fg-subtle">Sincronize para ver as pastas da biblioteca.</p>}
        {synced && folders.data?.length === 0 && <p className="mt-4 text-sm text-fg-subtle">Nenhuma pasta com vídeos encontrada.</p>}
        <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
          {folders.data?.map((f) => (
            <li key={f.driveId} className="rounded-lg border border-border bg-card-gradient p-4 shadow-card transition-base hover:border-border-strong">
              <FolderIcon className="text-accent" />
              <p className="mt-3 line-clamp-2 font-semibold leading-snug" title={f.name}>
                {f.name}
              </p>
              <p className="mt-2 text-xs text-fg-subtle tabular-nums">
                {formatNumber(f.videos)} vídeos · {formatDuration(f.durationMs)} · {formatBytes(f.bytes)}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
