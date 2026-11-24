import type { ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { Spinner } from "../../components/ui/Spinner";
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

function Splash({ children }: { children?: ReactNode }) {
  return (
    <div className="grid h-full place-items-center bg-canvas bg-hero">
      <div className="flex flex-col items-center gap-6 animate-fade-up">
        <Wordmark className="text-3xl" />
        {children ?? <Spinner className="size-5 text-fg-subtle" />}
      </div>
    </div>
  );
}
