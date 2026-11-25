import { useState } from "react";
import { Link } from "react-router";
import { Button } from "../../components/ui/Button";
import { AlertIcon, DriveIcon, RefreshIcon } from "../../components/ui/icons";
import { Notice } from "../../components/ui/Surface";
import { formatBytes, formatDuration, formatNumber, formatRelative } from "../../lib/format";
import { toAppError } from "../../lib/ipc";
import { useAuthStatus } from "../auth/useAuth";
import { LibraryCatalog } from "../catalog/LibraryCatalog";
import { useCourses } from "../catalog/useCatalog";
import { FolderPicker } from "../library/FolderPicker";
import { SyncProgressView, SyncResultView } from "../library/SyncPanel";
import { useLastResult, useLibrary, useStartSync } from "../library/useLibrary";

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
  const courses = useCourses(synced);
  const start = useStartSync();
  const running = view.running;
  const t = view.totals;
  const startErr = start.error ? toAppError(start.error) : null;

  return (
    <>
      <section className="border-b border-border px-10 pb-8 pt-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-fg-subtle">Biblioteca</p>
            <h1 className="mt-1 truncate text-4xl font-extrabold tracking-[-0.03em]">{root.name}</h1>
            <p className="mt-2 text-sm text-fg-muted tabular-nums">
              {synced && t
                ? [
                    courses.data ? `${formatNumber(courses.data.length)} cursos` : null,
                    `${formatNumber(t.videos)} aulas`,
                    formatDuration(t.durationMs),
                    formatBytes(t.bytes),
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "Ainda não sincronizada."}
            </p>
            <p className="mt-1 text-xs text-fg-subtle">
              Última sincronização: {formatRelative(view.state.lastSuccessAt)}
              {synced && (
                <>
                  {" · "}
                  <Link to="/estrutura" className="font-semibold text-fg-muted underline-offset-4 hover:text-fg hover:underline">
                    Ver estrutura do Drive
                  </Link>
                </>
              )}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onChangeFolder} disabled={!!running || offline}>
              Trocar pasta
            </Button>
            <Button variant="primary" icon={<RefreshIcon />} loading={start.isPending} disabled={!!running || offline} onClick={() => start.mutate("incremental")}>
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

      <div className="space-y-4 px-10 pt-6 empty:hidden">
        {running && <SyncProgressView p={running} />}
        {!running && result && <SyncResultView result={result} />}
        {startErr && <Notice tone="danger">{startErr.message}</Notice>}
      </div>

      {synced ? (
        <LibraryCatalog />
      ) : (
        !running && <p className="px-10 pt-8 text-sm text-fg-subtle">Sincronize para montar o catálogo de cursos.</p>
      )}
    </>
  );
}
