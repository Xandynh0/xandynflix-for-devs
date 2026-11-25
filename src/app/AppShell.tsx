import { NavLink, Outlet, useLocation } from "react-router";
import { Button } from "../components/ui/Button";
import { AlertIcon, CloudOffIcon, HomeIcon, SettingsIcon } from "../components/ui/icons";
import { Wordmark } from "../components/ui/Wordmark";
import { useAuthStatus, useReconnect } from "../features/auth/useAuth";
import { useSyncEvents } from "../features/library/useLibrary";
import { usePending } from "../features/review/ReviewPage";
import { initials } from "../lib/format";

const nav = [
  { to: "/", label: "Início", icon: HomeIcon, end: true },
  { to: "/revisao", label: "Revisão", icon: AlertIcon, end: false },
  { to: "/configuracoes", label: "Configurações", icon: SettingsIcon, end: false },
];

export function AppShell() {
  const { data } = useAuthStatus();
  const account = data?.state === "signed_in" ? data.account : null;
  const offline = data?.state === "signed_in" && data.offline;
  const reconnect = useReconnect();
  useSyncEvents();
  const { pathname } = useLocation();
  // "Início" representa toda a área da biblioteca (lista, curso, estrutura do Drive).
  const libraryArea = !pathname.startsWith("/configuracoes") && !pathname.startsWith("/revisao");
  const pendingCount = usePending().data?.length ?? 0;

  return (
    <div className="grid h-full grid-cols-[232px_1fr] bg-canvas">
      <aside className="flex flex-col border-r border-border bg-surface/60 px-4 py-6">
        <div className="px-2">
          <Wordmark className="text-[22px]" />
        </div>
        <nav className="mt-10 flex flex-col gap-1" aria-label="Principal">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `group flex h-10 items-center gap-3 rounded-md px-3 text-sm font-semibold transition-fast ${
                  isActive || (to === "/" && libraryArea) ? "bg-surface-raised text-fg" : "text-fg-subtle hover:bg-surface-raised/60 hover:text-fg"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={isActive || (to === "/" && libraryArea) ? "text-accent" : ""} />
                  {label}
                  {to === "/revisao" && pendingCount > 0 && (
                    <span className="ml-auto rounded-full bg-warning-soft px-2 text-xs font-bold tabular-nums text-warning" aria-label={`${pendingCount} pendentes`}>
                      {pendingCount}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        {account && (
          <div className="mt-auto flex items-center gap-3 rounded-md px-2 py-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">
              {initials(account.name, account.email)}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{account.name ?? "Conta Google"}</span>
              <span className="block truncate text-xs text-fg-subtle">{offline ? "Offline" : "Conectado"}</span>
            </span>
          </div>
        )}
      </aside>

      <main className="relative min-w-0 overflow-y-auto">
        {offline && (
          <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-warning/20 bg-warning-soft px-8 py-2.5 text-sm text-warning backdrop-blur">
            <CloudOffIcon width={18} height={18} />
            <span className="flex-1">Sem conexão com o Google. O que já foi sincronizado continua disponível.</span>
            <Button size="sm" variant="ghost" loading={reconnect.isPending} onClick={() => reconnect.mutate()}>
              Tentar novamente
            </Button>
          </div>
        )}
        <Outlet />
      </main>
    </div>
  );
}
