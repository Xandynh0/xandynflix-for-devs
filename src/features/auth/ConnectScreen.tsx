import { Button } from "../../components/ui/Button";
import { DriveIcon, PlayIcon, ShieldIcon } from "../../components/ui/icons";
import { Notice } from "../../components/ui/Surface";
import { api, toAppError } from "../../lib/ipc";
import { AuthCard, AuthLayout, Feature } from "./AuthLayout";
import { useLogin } from "./useAuth";

export function ConnectScreen({ notice }: { notice?: string | null }) {
  const login = useLogin();
  const err = login.error ? toAppError(login.error) : null;
  const cancelled = err?.code === "cancelled";

  return (
    <AuthLayout
      aside={
        <ol className="mt-8 max-w-md border-b border-border xl:mt-10">
          <Feature index="01" icon={<DriveIcon />} title="Direto do Google Drive" text="Os vídeos são lidos sob demanda; nada é duplicado." />
          <Feature index="02" icon={<PlayIcon />} title="Player integrado" text="Retome cada aula do ponto exato onde parou." />
          <Feature index="03" icon={<ShieldIcon />} title="Somente leitura" text="O app nunca altera, move ou compartilha seus arquivos." />
        </ol>
      }
    >
      <AuthCard eyebrow="Acesso" title="Conecte sua conta">
        <p className="mt-3 text-sm leading-relaxed text-fg-muted">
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

        <p className="mt-6 border-t border-border pt-4 text-xs leading-relaxed text-fg-subtle">
          Permissão solicitada: <span className="text-fg-muted">ver e baixar arquivos do Google Drive</span> (somente
          leitura).
        </p>
      </AuthCard>
    </AuthLayout>
  );
}
