import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { Notice, Surface } from "../../components/ui/Surface";
import { formatBytes, percent } from "../../lib/format";
import { api, toAppError } from "../../lib/ipc";
import { useAuthStatus, useLogout, useReconnect } from "../auth/useAuth";
import { LibrarySection } from "../library/LibrarySection";

const GB = 1e9; // unidade decimal, como no restante da interface
export const CACHE_OPTIONS = [0, 1, 2, 5, 10, 20, 50].map((g) => g * GB);

export function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl px-10 py-12 animate-fade-up">
      <h1 className="text-3xl font-extrabold tracking-[-0.03em]">Configurações</h1>
      <div className="mt-8 space-y-6">
        <AccountSection />
        <LibrarySection />
        <StorageSection />
        <AboutSection />
      </div>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Surface className="p-6">
      <h2 className="text-base font-bold">{title}</h2>
      {description && <p className="mt-1 text-sm text-fg-subtle">{description}</p>}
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
          <p className="truncate font-semibold">{account.name ?? "Conta Google"}</p>
          <p className="selectable truncate text-sm text-fg-muted">{account.email ?? "—"}</p>
          <p className={`mt-1 text-xs font-semibold ${offline ? "text-warning" : "text-success"}`}>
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
        <span className="font-semibold">Cache de vídeo</span>
        <span className="tabular-nums text-fg-muted">
          {formatBytes(used)} de {limit === 0 ? "0 B (desativado)" : formatBytes(limit)}
        </span>
      </div>
      <div
        className="mt-2.5 h-2 overflow-hidden rounded-full bg-surface-raised"
        role="progressbar"
        aria-label="Uso do cache"
        aria-valuenow={Math.round(percent(used, limit))}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="h-full rounded-full bg-accent transition-base" style={{ width: `${percent(used, limit)}%` }} />
      </div>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <label className="text-sm">
          <span className="mb-1.5 block font-semibold">Limite do cache</span>
          <select
            className="h-10 min-w-44 rounded-md border border-border bg-surface-raised px-3 text-sm text-fg transition-fast hover:border-border-strong"
            value={limit}
            disabled={settings.isPending || setLimit.isPending}
            onChange={(e) => setLimit.mutate(Number(e.target.value))}
          >
            {(CACHE_OPTIONS.includes(limit) ? CACHE_OPTIONS : [...CACHE_OPTIONS, limit].sort((a, b) => a - b)).map((v) => (
              <option key={v} value={v}>
                {v === 0 ? "Desativado (só streaming)" : formatBytes(v)}
              </option>
            ))}
          </select>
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
      <dl className="grid grid-cols-[160px_1fr] gap-y-2.5 text-sm">
        <dt className="text-fg-subtle">Versão</dt>
        <dd className="tabular-nums">{d?.version ?? "—"}</dd>
        <dt className="text-fg-subtle">Banco de dados</dt>
        <dd className="tabular-nums">schema v{d?.schemaVersion ?? "—"}</dd>
        <dt className="text-fg-subtle">Dados locais</dt>
        <dd className="selectable truncate text-fg-muted">{d?.dataDir ?? "—"}</dd>
      </dl>
    </Section>
  );
}
