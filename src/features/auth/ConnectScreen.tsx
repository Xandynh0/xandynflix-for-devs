import { Button } from "../../components/ui/Button";
import { DriveIcon, PlayIcon, ShieldIcon } from "../../components/ui/icons";
import { Notice, Surface } from "../../components/ui/Surface";
import { api, toAppError } from "../../lib/ipc";
import { AuthLayout, Feature } from "./AuthLayout";
import { useLogin } from "./useAuth";

export function ConnectScreen({ notice }: { notice?: string | null }) {
  const login = useLogin();
  const err = login.error ? toAppError(login.error) : null;
  const cancelled = err?.code === "cancelled";

  return (
    <AuthLayout
      aside={
        <ul className="mt-10 space-y-4">
          <Feature icon={<DriveIcon />} title="Direto do Google Drive" text="Os vídeos são lidos sob demanda; nada é duplicado." />
          <Feature icon={<PlayIcon />} title="Player integrado" text="Retome cada aula do ponto exato onde parou." />
          <Feature icon={<ShieldIcon />} title="Somente leitura" text="O app nunca altera, move ou compartilha seus arquivos." />
        </ul>
      }
    >
      <Surface className="mx-auto w-full max-w-md p-8">
        <h2 className="text-2xl font-bold tracking-[-0.02em]">Conecte sua conta</h2>
        <p className="mt-2 text-sm leading-relaxed text-fg-muted">
          O login acontece na página oficial do Google, no seu navegador. O acesso fica guardado no cofre de credenciais
          do Windows.
        </p>

        {notice && <Notice className="mt-5">{notice}</Notice>}
        {err && !cancelled && (
          <Notice tone="danger" className="mt-5">
            {err.message}
          </Notice>
        )}

        {login.isPending ? (
          <div className="mt-7 space-y-3" aria-live="polite">
            <Button variant="primary" size="lg" className="w-full" loading>
              Aguardando o navegador…
            </Button>
            <p className="text-center text-sm text-fg-subtle">Conclua o login na janela do Google que foi aberta.</p>
            <Button variant="ghost" size="sm" className="mx-auto flex" onClick={() => api.cancelLogin()}>
              Cancelar
            </Button>
          </div>
        ) : (
          <Button variant="primary" size="lg" className="mt-7 w-full" onClick={() => login.mutate()}>
            Conectar com Google
          </Button>
        )}

        <p className="mt-6 text-xs leading-relaxed text-fg-subtle">
          Permissão solicitada: <span className="text-fg-muted">ver e baixar arquivos do Google Drive</span> (somente
          leitura).
        </p>
      </Surface>
    </AuthLayout>
  );
}
