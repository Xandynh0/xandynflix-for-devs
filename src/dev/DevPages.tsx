// Páginas SÓ de desenvolvimento (npm run dev / tauri dev). Não entram no build de produção:
// App.tsx só as importa quando `import.meta.env.DEV` é verdadeiro.
import { useEffect } from "react";
import { Link, Navigate, Route, Routes, useSearchParams } from "react-router";
import { isTauri } from "../lib/ipc";
import { mockControl } from "../lib/ipc-mock";
import { UiPage } from "./UiPage";

export default function DevPages() {
  return (
    <Routes>
      <Route path="ui" element={<UiPage />} />
      <Route path="demo" element={<Demo />} />
      <Route path="*" element={<Index />} />
    </Routes>
  );
}

/**
 * /dev/demo?para=/caminho — só no NAVEGADOR (backend simulado): entra com a biblioteca fictícia
 * dos testes, já sincronizada, e abre a tela pedida. Dentro do Tauri o backend é o real: não faz nada.
 * Opções: `offline=1`; `conta=desconectado` (tela de conexão) ou `conta=sem-config` (configuração do cliente).
 */
function Demo() {
  const [params] = useSearchParams();
  const to = params.get("para") ?? "/";
  const offline = params.get("offline") === "1";
  const conta = params.get("conta");
  const browser = !isTauri();
  useEffect(() => {
    if (!browser) return;
    const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
    mockControl.reset({
      signedIn: conta !== "desconectado" && conta !== "sem-config",
      hasClientConfig: conta !== "sem-config",
      offline,
      roots: [root],
      synced: new Set([1]),
      lastSuccessAt: new Date().toISOString(),
    });
  }, [browser, offline, conta]);
  if (!browser) return <Index note="/dev/demo só funciona no navegador (npm run dev), com o backend simulado." />;
  return <Navigate to={to} replace />;
}

function Index({ note }: { note?: string }) {
  return (
    <div className="h-full overflow-y-auto bg-canvas p-10 text-fg">
      <p className="font-data text-micro uppercase text-fg-subtle">Desenvolvimento</p>
      {note && <p className="mt-3 text-sm text-warning">{note}</p>}
      <ul className="mt-4 space-y-2">
        <li>
          <Link className="font-bold underline underline-offset-4" to="/dev/ui">
            /dev/ui — componentes base
          </Link>
        </li>
        <li>
          <Link className="font-bold underline underline-offset-4" to="/dev/demo">
            /dev/demo — app com a biblioteca fictícia (navegador)
          </Link>
        </li>
      </ul>
    </div>
  );
}
