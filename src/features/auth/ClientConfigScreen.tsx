import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { KeyIcon } from "../../components/ui/icons";
import { Notice, Surface } from "../../components/ui/Surface";
import { pickJsonFile, toAppError } from "../../lib/ipc";
import { AuthLayout } from "./AuthLayout";
import { useImportClientConfig } from "./useAuth";

const steps = [
  "No Google Cloud Console, ative a Google Drive API.",
  "Em Google Auth Platform, crie um cliente do tipo “App para computador”.",
  "Baixe o JSON do cliente e selecione-o abaixo.",
];

export function ClientConfigScreen() {
  const imp = useImportClientConfig();
  const [picking, setPicking] = useState(false);
  const err = imp.error ? toAppError(imp.error) : null;

  async function choose() {
    setPicking(true);
    try {
      const path = await pickJsonFile();
      if (path) imp.mutate(path);
    } finally {
      setPicking(false);
    }
  }

  return (
    <AuthLayout>
      <Surface className="mx-auto w-full max-w-md p-8">
        <span className="grid size-11 place-items-center rounded-md bg-accent-soft text-accent">
          <KeyIcon />
        </span>
        <h2 className="mt-5 text-2xl font-bold tracking-[-0.02em]">Configure o acesso ao Google</h2>
        <p className="mt-2 text-sm leading-relaxed text-fg-muted">
          Uma única vez: o app precisa do arquivo de identificação do seu projeto no Google Cloud (gratuito).
        </p>
        <ol className="mt-6 space-y-3">
          {steps.map((s, i) => (
            <li key={s} className="flex gap-3 text-sm text-fg-muted">
              <span className="grid size-6 shrink-0 place-items-center rounded-full border border-border text-xs font-bold text-fg">
                {i + 1}
              </span>
              <span className="pt-0.5">{s}</span>
            </li>
          ))}
        </ol>
        {err && (
          <Notice tone="danger" className="mt-5">
            {err.message}
          </Notice>
        )}
        <Button variant="primary" size="lg" className="mt-7 w-full" loading={picking || imp.isPending} onClick={choose}>
          Selecionar arquivo JSON
        </Button>
        <p className="mt-4 text-xs text-fg-subtle">O arquivo é validado e copiado para a pasta de configuração do app.</p>
      </Surface>
    </AuthLayout>
  );
}
