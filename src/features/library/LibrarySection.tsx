import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Notice, Surface } from "../../components/ui/Surface";
import { formatDateTime, formatNumber, formatRelative, formatSeconds } from "../../lib/format";
import { toAppError, type RunStatus, type SyncRun } from "../../lib/ipc";
import { useAuthStatus } from "../auth/useAuth";
import { FolderPicker } from "./FolderPicker";
import { SyncProgressView } from "./SyncPanel";
import { useLibrary, useStartSync, useSyncHistory } from "./useLibrary";

const STATUS: Record<RunStatus, { label: string; tone: string }> = {
  running: { label: "Em andamento", tone: "text-fg-muted" },
  success: { label: "Concluída", tone: "text-success" },
  failed: { label: "Falhou", tone: "text-danger" },
  cancelled: { label: "Cancelada", tone: "text-fg-subtle" },
  interrupted: { label: "Interrompida", tone: "text-warning" },
};

export function LibrarySection() {
  const lib = useLibrary();
  const history = useSyncHistory();
  const start = useStartSync();
  const { data: auth } = useAuthStatus();
  const offline = auth?.state === "signed_in" && auth.offline;
  const [picking, setPicking] = useState(false);
  const view = lib.data;
  const root = view?.root;
  const busy = !!view?.running;

  return (
    <Surface className="p-6">
      <h2 className="font-display text-section text-fg">Biblioteca</h2>
      <p className="mt-1.5 text-sm text-fg-muted">Pasta do Meu Drive usada como fonte dos cursos. A sincronização é manual e somente leitura.</p>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 text-sm">
          <p className="truncate font-bold">{root?.name ?? "Nenhuma pasta escolhida"}</p>
          {root && (
            <p className="font-data mt-1 text-meta text-fg-subtle">
              {root.available ? "Acessível" : <span className="text-danger">Inacessível no Drive</span>} · última sincronização{" "}
              {formatRelative(view?.state.lastSuccessAt)} · última completa {formatRelative(view?.state.lastFullSyncAt)}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <Button size="sm" variant="ghost" disabled={busy || offline} onClick={() => setPicking(true)}>
            {root ? "Trocar pasta" : "Escolher pasta"}
          </Button>
          {root && (
            <>
              <Button size="sm" disabled={busy || offline} loading={start.isPending && start.variables === "full"} onClick={() => start.mutate("full")}>
                Sincronização completa
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={busy || offline}
                loading={start.isPending && start.variables === "incremental"}
                onClick={() => start.mutate("incremental")}
              >
                Sincronizar agora
              </Button>
            </>
          )}
        </div>
      </div>
      {view?.running && (
        <div className="mt-5">
          <SyncProgressView p={view.running} />
        </div>
      )}
      {start.error && (
        <Notice tone="danger" className="mt-4">
          {toAppError(start.error).message}
        </Notice>
      )}

      {root && (
        <div className="mt-6">
          <h3 className="font-data text-micro uppercase text-fg-subtle">Histórico</h3>
          {history.data?.length === 0 && <p className="mt-3 text-sm text-fg-muted">Nenhuma sincronização ainda.</p>}
          {!!history.data?.length && (
            <table className="mt-3 w-full text-left text-sm">
              <thead className="font-data text-micro uppercase text-fg-subtle">
                <tr>
                  <th className="py-2 font-medium">Quando</th>
                  <th className="py-2 font-medium">Tipo</th>
                  <th className="py-2 font-medium">Resultado</th>
                  <th className="py-2 font-medium">Alterações</th>
                  <th className="py-2 text-right font-medium">Duração</th>
                </tr>
              </thead>
              <tbody className="font-data text-meta tabular-nums">
                {history.data.map((r) => (
                  <HistoryRow key={r.id} r={r} />
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {picking && <FolderPicker onClose={() => setPicking(false)} currentRootName={root?.name} />}
    </Surface>
  );
}

function HistoryRow({ r }: { r: SyncRun }) {
  const st = STATUS[r.status];
  const ms = r.finishedAt ? new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime() : null;
  const changes =
    r.status === "success"
      ? `+${formatNumber(r.added ?? 0)} ~${formatNumber((r.updated ?? 0) + (r.moved ?? 0))} −${formatNumber(r.removed ?? 0)}`
      : "—";
  return (
    <tr className="border-t border-border" title={r.errorMessage ?? r.note ?? undefined}>
      <td className="py-2">{formatDateTime(r.startedAt)}</td>
      <td className="py-2 text-fg-muted">{(r.effectiveMode ?? r.requestedMode) === "full" ? "Completa" : "Rápida"}</td>
      <td className={`py-2 font-bold ${st.tone}`}>{st.label}</td>
      <td className="py-2 text-fg-muted">{changes}</td>
      <td className="py-2 text-right text-fg-muted">{ms != null ? formatSeconds(ms) : "—"}</td>
    </tr>
  );
}
