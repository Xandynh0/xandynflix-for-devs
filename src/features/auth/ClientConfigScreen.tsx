import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { KeyIcon } from "../../components/ui/icons";
import { Notice } from "../../components/ui/Surface";
import { pickJsonFile, toAppError } from "../../lib/ipc";
import { AuthCard, AuthLayout } from "./AuthLayout";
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
      <AuthCard eyebrow="Primeira configuração" title="Configure o acesso ao Google">
        <p className="mt-3 flex gap-3 text-sm leading-relaxed text-fg-muted">
          <KeyIcon width={18} height={18} className="mt-0.5 shrink-0 text-accent" />
          <span>Uma única vez: o app precisa do arquivo de identificação do seu projeto no Google Cloud (gratuito).</span>
        </p>
        <ol className="mt-6 border-b border-border">
          {steps.map((s, i) => (
            <li key={s} className="flex gap-4 border-t border-border py-3 text-sm text-fg-muted">
              <span className="font-data shrink-0 pt-px text-meta text-accent">{String(i + 1).padStart(2, "0")}</span>
              <span>{s}</span>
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
      </AuthCard>
    </AuthLayout>
  );
}
