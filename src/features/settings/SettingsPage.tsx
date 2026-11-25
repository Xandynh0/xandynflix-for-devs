import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/form";
import { Notice, PageHeader, Surface } from "../../components/ui/Surface";
import { formatBytes, percent } from "../../lib/format";
import { api, toAppError } from "../../lib/ipc";
import { useAuthStatus, useLogout, useReconnect } from "../auth/useAuth";
import { LibrarySection } from "../library/LibrarySection";

const GB = 1e9; // unidade decimal, como no restante da interface
export const CACHE_OPTIONS = [0, 1, 2, 5, 10, 20, 50].map((g) => g * GB);

export function SettingsPage() {
  return (
    <div className="px-10 pb-16 pt-10 animate-fade-up">
      <div className="mx-auto max-w-3xl">
        <PageHeader eyebrow="Preferências" title="Configurações" />
        <div className="mt-8 space-y-6">
          <AccountSection />
          <LibrarySection />
          <StorageSection />
          <AboutSection />
        </div>
      </div>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Surface className="p-6">
      <h2 className="font-display text-section text-fg">{title}</h2>
      {description && <p className="mt-1.5 text-sm text-fg-muted">{description}</p>}
      <div className="mt-5">{children}</div>
    </Surface>
  );
}

function AccountSection() {
  const { data } = useAuthStatus();
  const logout = useLogout();
  const reconnect = useReconnect();
  const [confirming, setConfirming] = useState(false);
  if (data?.state !== "signed_in") return null;
  const { account, offline } = data;

  return (
    <Section title="Conta Google" description="Acesso somente leitura ao Google Drive.">
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
          <p className="truncate font-bold">{account.name ?? "Conta Google"}</p>
          <p className="selectable truncate text-sm text-fg-muted">{account.email ?? "—"}</p>
          <p className="font-data mt-1.5 flex items-center gap-1.5 text-micro uppercase text-fg-subtle">
            <span aria-hidden="true" className={`size-1.5 shrink-0 ${offline ? "bg-warning" : "bg-success"}`} />
            {offline ? "Offline — usando dados salvos" : "Conectado"}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {offline && (
            <Button size="sm" loading={reconnect.isPending} onClick={() => reconnect.mutate()}>
              Reconectar
            </Button>
          )}
          {confirming ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                Cancelar
              </Button>
              <Button size="sm" variant="danger" loading={logout.isPending} onClick={() => logout.mutate()}>
                Confirmar desconexão
              </Button>
            </>
          ) : (
            <Button size="sm" variant="danger" onClick={() => setConfirming(true)}>
              Desconectar
            </Button>
          )}
        </div>
      </div>
      {confirming && (
        <p className="mt-4 text-sm text-fg-subtle">
          A credencial será removida deste computador, uma sincronização em andamento será cancelada e o cache de vídeo
          será limpo. Seus arquivos no Drive não são afetados.
        </p>
      )}
      {logout.error && (
        <Notice tone="danger" className="mt-4">
          {toAppError(logout.error).message}
        </Notice>
      )}
    </Section>
  );
}

function StorageSection() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["settings"], queryFn: api.settings });
  const usage = useQuery({ queryKey: ["cache"], queryFn: api.cacheUsage, refetchInterval: 5000 });
  const setLimit = useMutation({
    mutationFn: api.setCacheLimit,
    onSuccess: (s) => {
      qc.setQueryData(["settings"], s);
      qc.invalidateQueries({ queryKey: ["cache"] });
    },
  });
  const clear = useMutation({ mutationFn: api.clearCache, onSuccess: (u) => qc.setQueryData(["cache"], u) });

  const limit = settings.data?.cacheLimitBytes ?? 0;
  const used = usage.data?.used_bytes ?? 0;
  const err = setLimit.error ?? clear.error;

  return (
    <Section
      title="Armazenamento"
      description="Os cursos continuam no Google Drive. Aqui ficam só trechos de vídeo assistidos recentemente, para reabrir mais rápido."
    >
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-bold">Cache de vídeo</span>
        <span className="font-data text-meta tabular-nums text-fg-muted">
          {formatBytes(used)} de {limit === 0 ? "0 B (desativado)" : formatBytes(limit)}
        </span>
      </div>
      <div
        className="mt-3 h-2 overflow-hidden bg-surface-raised"
        role="progressbar"
        aria-label="Uso do cache"
        aria-valuenow={Math.round(percent(used, limit))}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="h-full bg-accent transition-base" style={{ width: `${percent(used, limit)}%` }} />
      </div>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <label className="text-sm">
          <span className="font-data mb-2 block text-micro uppercase text-fg-subtle">Limite do cache</span>
          <Select
            className="min-w-44"
            value={limit}
            disabled={settings.isPending || setLimit.isPending}
            onChange={(e) => setLimit.mutate(Number(e.target.value))}
          >
            {(CACHE_OPTIONS.includes(limit) ? CACHE_OPTIONS : [...CACHE_OPTIONS, limit].sort((a, b) => a - b)).map((v) => (
              <option key={v} value={v}>
                {v === 0 ? "Desativado (só streaming)" : formatBytes(v)}
              </option>
            ))}
          </Select>
        </label>
        <Button loading={clear.isPending} disabled={used === 0} onClick={() => clear.mutate()}>
          Limpar cache
        </Button>
      </div>
      {err && (
        <Notice tone="danger" className="mt-4">
          {toAppError(err).message}
        </Notice>
      )}
    </Section>
  );
}

function AboutSection() {
  const info = useQuery({ queryKey: ["appInfo"], queryFn: api.appInfo });
  const d = info.data;
  return (
    <Section title="Sobre">
      <dl className="grid grid-cols-[160px_1fr] items-baseline gap-y-3">
        <dt className="font-data text-micro uppercase text-fg-subtle">Versão</dt>
        <dd className="font-data text-meta tabular-nums text-fg">{d?.version ?? "—"}</dd>
        <dt className="font-data text-micro uppercase text-fg-subtle">Banco de dados</dt>
        <dd className="font-data text-meta tabular-nums text-fg">schema v{d?.schemaVersion ?? "—"}</dd>
        <dt className="font-data text-micro uppercase text-fg-subtle">Dados locais</dt>
        <dd className="font-data selectable truncate text-meta text-fg-muted">{d?.dataDir ?? "—"}</dd>
      </dl>
    </Section>
  );
}
