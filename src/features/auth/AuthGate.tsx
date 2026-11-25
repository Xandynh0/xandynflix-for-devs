import type { ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { Wordmark } from "../../components/ui/Wordmark";
import { toAppError } from "../../lib/ipc";
import { ClientConfigScreen } from "./ClientConfigScreen";
import { ConnectScreen } from "./ConnectScreen";
import { useAuthStatus } from "./useAuth";

/** Decide o que mostrar conforme o estado da autenticação. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { data, error, isPending, refetch } = useAuthStatus();

  if (isPending) return <Splash />;
  if (error)
    return (
      <Splash>
        <p className="max-w-sm text-center text-sm text-danger">{toAppError(error).message}</p>
        <Button onClick={() => refetch()}>Tentar novamente</Button>
      </Splash>
    );
  switch (data.state) {
    case "needs_client_config":
      return <ClientConfigScreen />;
    case "signed_out":
      return <ConnectScreen notice={data.notice} />;
    case "signed_in":
      return <>{children}</>;
  }
}

/** Abertura: marca no centro e, enquanto carrega, a barra amarela de assinatura pulsando. */
function Splash({ children }: { children?: ReactNode }) {
  return (
    <div className="grid h-full place-items-center bg-canvas">
      <div className="flex flex-col items-center gap-8 animate-fade-up">
        <Wordmark className="text-[40px]" />
        {children ?? (
          <span role="status" aria-label="Carregando" className="block h-[3px] w-28 bg-accent animate-pulse motion-reduce:animate-none" />
        )}
      </div>
    </div>
  );
}
