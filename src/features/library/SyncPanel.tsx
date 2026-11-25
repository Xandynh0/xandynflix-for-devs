import { Button } from "../../components/ui/Button";
import { AlertIcon, CheckIcon } from "../../components/ui/icons";
import { Spinner } from "../../components/ui/Spinner";
import { formatBytes, formatNumber, formatSeconds } from "../../lib/format";
import type { SyncFinished, SyncPhase, SyncProgress, SyncRun } from "../../lib/ipc";
import { useCancelSync, useStartSync } from "./useLibrary";

export const PHASE_LABEL: Record<SyncPhase, string> = {
  starting: "Preparando…",
  scanning: "Lendo as pastas do Drive…",
  fetching_changes: "Verificando alterações no Drive…",
  scanning_new_folders: "Lendo pastas novas…",
  committing: "Salvando o catálogo…",
};

/** Progresso ao vivo (total desconhecido durante a varredura → barra indeterminada). */
export function SyncProgressView({ p }: { p: SyncProgress }) {
  const cancel = useCancelSync();
  return (
    <div className="border border-border bg-surface p-5" role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Spinner className="size-5 text-accent" />
          <div>
            <p className="font-bold">{PHASE_LABEL[p.phase] ?? "Sincronizando…"}</p>
            <p className="font-data mt-0.5 text-meta text-fg-subtle">
              {p.mode === "incremental" ? "Sincronização rápida" : "Sincronização completa"} · {formatSeconds(p.elapsedMs)}
            </p>
          </div>
        </div>
        <Button size="sm" variant="ghost" loading={cancel.isPending} onClick={() => cancel.mutate()}>
          Cancelar
        </Button>
      </div>
      {/* Total desconhecido durante a varredura: barra amarela pulsando (como a abertura do app). */}
      <div className="mt-4 h-[3px] overflow-hidden bg-surface-raised">
        <div className="h-full w-full bg-accent animate-pulse motion-reduce:animate-none" />
      </div>
      <dl className="mt-4 grid grid-cols-4 gap-3">
        <Stat label="Pastas lidas" value={formatNumber(p.foldersScanned)} />
        <Stat label="Itens" value={formatNumber(p.itemsFound)} />
        <Stat label="Vídeos" value={formatNumber(p.videosFound)} />
        <Stat label="Tamanho" value={formatBytes(p.bytesFound)} />
      </dl>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-data text-micro uppercase text-fg-subtle">{label}</dt>
      <dd className="font-data mt-1 text-[15px] font-bold tabular-nums text-fg">{value}</dd>
    </div>
  );
}

function durationOf(run: SyncRun): number | null {
  if (!run.finishedAt) return null;
  return new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
}

/** Resultado de uma sincronização concluída (sucesso, cancelamento ou erro). */
export function SyncResultView({ result }: { result: SyncFinished }) {
  const start = useStartSync();
  const run = result.run;
  if (result.ok && run) {
    const changed = (run.added ?? 0) + (run.updated ?? 0) + (run.moved ?? 0) + (run.removed ?? 0) + (run.restored ?? 0);
    const ms = durationOf(run);
    return (
      <div className="flex items-start gap-3 border-l-[3px] border-success bg-surface p-5" role="status">
        <CheckIcon className="mt-0.5 shrink-0 text-success" />
        <div className="text-sm">
          <p className="font-bold">
            Sincronização concluída{ms != null ? ` em ${formatSeconds(ms)}` : ""}
            {run.effectiveMode === "full" ? " (completa)" : ""}.
          </p>
          <p className="mt-1 text-fg-muted">
            {changed === 0
              ? "Nenhuma alteração desde a última sincronização."
              : [
                  run.added ? `${formatNumber(run.added)} adicionados` : null,
                  run.updated ? `${formatNumber(run.updated)} alterados` : null,
                  run.moved ? `${formatNumber(run.moved)} movidos` : null,
                  run.removed ? `${formatNumber(run.removed)} removidos` : null,
                  run.restored ? `${formatNumber(run.restored)} restaurados` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </p>
          {run.note && <p className="mt-1 text-fg-subtle">{run.note}</p>}
        </div>
      </div>
    );
  }
  const cancelled = result.error?.code === "cancelled";
  return (
    <div
      className={`flex items-start justify-between gap-4 border-l-[3px] p-5 text-sm ${cancelled ? "border-border-strong bg-surface" : "border-danger bg-danger-soft"}`}
      role="status"
    >
      <div className="flex gap-3">
        <AlertIcon className={`mt-0.5 shrink-0 ${cancelled ? "text-fg-subtle" : "text-danger"}`} />
        <div>
          <p className="font-bold">{cancelled ? "Sincronização cancelada." : "A sincronização não foi concluída."}</p>
          <p className="mt-1 text-fg-muted">
            {cancelled ? "" : `${result.error?.message ?? "Erro desconhecido."} `}O catálogo anterior foi mantido sem alterações.
          </p>
        </div>
      </div>
      {result.error?.code !== "signed_out" && (
        <Button size="sm" loading={start.isPending} onClick={() => start.mutate(run?.requestedMode ?? "incremental")}>
          Tentar novamente
        </Button>
      )}
    </div>
  );
}
