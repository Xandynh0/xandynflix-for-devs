import { NavLink, Outlet, useLocation } from "react-router";
import { CloudOffIcon, CompassIcon, HomeIcon, AlertIcon, RouteIcon, SettingsIcon, TrophyIcon } from "../components/ui/icons";
import { StudyWidget } from "../features/progress/StudyWidget";
import { Wordmark } from "../components/ui/Wordmark";
import { useAuthStatus, useReconnect } from "../features/auth/useAuth";
import { useSyncEvents } from "../features/library/useLibrary";
import { usePending } from "../features/review/ReviewPage";
import { initials } from "../lib/format";
import { Spinner } from "../components/ui/Spinner";

const nav = [
  { to: "/", label: "Início", icon: HomeIcon, end: true },
  { to: "/explorar", label: "Explorar", icon: CompassIcon, end: false },
  { to: "/trilhas", label: "Trilhas", icon: RouteIcon, end: false },
  { to: "/progresso", label: "Progresso", icon: TrophyIcon, end: false },
  { to: "/revisao", label: "Revisão", icon: AlertIcon, end: false },
  { to: "/configuracoes", label: "Configurações", icon: SettingsIcon, end: false },
];

/**
 * Moldura do app: barra lateral (marca, navegação, conta) + área de conteúdo.
 * O item ativo é uma "aba" recortada na cor do fundo do conteúdo, com a barra amarela de 3 px
 * colada à borda — a mesma assinatura do botão principal, na vertical.
 */
export function AppShell() {
  const { data } = useAuthStatus();
  const account = data?.state === "signed_in" ? data.account : null;
  const offline = data?.state === "signed_in" && data.offline;
  const reconnect = useReconnect();
  useSyncEvents();
  const { pathname } = useLocation();
  // "Início" representa toda a área da biblioteca (lista, curso, estrutura do Drive).
  const libraryArea = !["/configuracoes", "/revisao", "/progresso", "/trilhas", "/explorar", "/areas"].some((p) => pathname.startsWith(p));
  // "Explorar" representa também as páginas de área.
  const exploreArea = pathname.startsWith("/areas");
  const pendingCount = usePending().data?.length ?? 0;

  return (
    <div className="grid h-full grid-cols-[232px_1fr] bg-canvas">
      <aside className="flex min-h-0 flex-col border-r border-border bg-surface">
        <div className="flex h-[72px] shrink-0 items-center border-b border-border px-6">
          <Wordmark className="text-[19px]" />
        </div>

        <nav className="mt-6 flex flex-col" aria-label="Principal">
          <p className="font-data mb-2 px-6 text-micro uppercase text-fg-subtle" aria-hidden="true">
            Navegação
          </p>
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => {
                const on = isActive || (to === "/" && libraryArea) || (to === "/explorar" && exploreArea);
                return `group flex h-12 items-center gap-3.5 px-6 text-[15px] font-bold transition-fast ${
                  on ? "bg-canvas text-fg shadow-bar-start" : "text-fg-muted hover:bg-surface-raised hover:text-fg"
                }`;
              }}
            >
              {({ isActive }) => {
                const on = isActive || (to === "/" && libraryArea) || (to === "/explorar" && exploreArea);
                return (
                  <>
                    <Icon className={on ? "text-accent" : "text-fg-subtle transition-fast group-hover:text-fg"} />
                    {label}
                    {to === "/revisao" && pendingCount > 0 && (
                      <span
                        className="font-data ml-auto grid h-5 min-w-5 place-items-center border border-warning/70 px-1 text-micro font-bold tabular-nums tracking-normal text-warning"
                        aria-label={`${pendingCount} pendentes`}
                      >
                        {pendingCount}
                      </span>
                    )}
                  </>
                );
              }}
            </NavLink>
          ))}
        </nav>

        <StudyWidget />

        {account && (
          <div className="mt-auto flex items-center gap-3 border-t border-border px-6 py-4">
            <span className="font-display grid size-9 shrink-0 place-items-center bg-brand text-[13px] text-brand-fg" aria-hidden="true">
              {initials(account.name, account.email)}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold">{account.name ?? "Conta Google"}</span>
              <span className="font-data mt-0.5 flex items-center gap-1.5 text-micro uppercase text-fg-subtle">
                <span aria-hidden="true" className={`size-1.5 shrink-0 ${offline ? "bg-warning" : "bg-success"}`} />
                {offline ? "Offline" : "Conectado"}
              </span>
            </span>
          </div>
        )}
      </aside>

      <main className="relative min-w-0 overflow-y-auto">
        {offline && (
          <div className="sticky top-0 z-10 flex min-h-11 items-center gap-3 bg-warning px-8 py-2 text-sm font-bold text-canvas">
            <CloudOffIcon width={18} height={18} className="shrink-0" />
            <span className="flex-1">Sem conexão com o Google. O que já foi sincronizado continua disponível.</span>
            <button
              type="button"
              disabled={reconnect.isPending}
              aria-busy={reconnect.isPending || undefined}
              onClick={() => reconnect.mutate()}
              className="inline-flex h-8 shrink-0 items-center gap-2 border-2 border-canvas px-3 text-[13px] font-bold text-canvas transition-fast hover:bg-canvas hover:text-warning disabled:cursor-progress"
            >
              {reconnect.isPending && <Spinner className="size-4" />}
              Tentar novamente
            </button>
          </div>
        )}
        <Outlet />
      </main>
    </div>
  );
}
