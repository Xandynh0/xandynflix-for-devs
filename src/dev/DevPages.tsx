// Páginas SÓ de desenvolvimento (npm run dev / tauri dev). Não entram no build de produção:
// App.tsx só as importa quando `import.meta.env.DEV` é verdadeiro.
import { useEffect } from "react";
import { Link, Navigate, Route, Routes, useSearchParams } from "react-router";
import { isTauri } from "../lib/ipc";
import { mockControl } from "../lib/ipc-mock";
import { mockStudy, seedLesson } from "../lib/ipc-mock-progress";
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
 * Opções: `offline=1`; `conta=desconectado` (tela de conexão) ou `conta=sem-config` (configuração do cliente);
 * `progresso=1` (progresso fictício de exemplo: curso Aurora em andamento, Órbita Baixa concluído,
 * sequência de 3 dias em risco e algumas conquistas).
 */
function Demo() {
  const [params] = useSearchParams();
  const to = params.get("para") ?? "/";
  const offline = params.get("offline") === "1";
  const conta = params.get("conta");
  const progresso = params.get("progresso") === "1";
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
    if (progresso) {
      const st = mockControl.state.progress;
      const now = Date.now();
      seedLesson(st, { lessonId: "v-o11", courseId: "c-orbita", completed: true, coveredS: 360, durationS: 360, lastWatchedAtMs: now - 9e6 });
      seedLesson(st, { lessonId: "v-o12", courseId: "c-orbita", completed: true, coveredS: 540, durationS: 540, lastWatchedAtMs: now - 8e6 });
      seedLesson(st, { lessonId: "v-a12", courseId: "c-aurora", completed: true, coveredS: 470, durationS: 480, lastWatchedAtMs: now - 7e6 });
      seedLesson(st, { lessonId: "v-a13", courseId: "c-aurora", coveredS: 300, durationS: 720, positionS: 310, lastWatchedAtMs: now - 6e6 });
      // painel de estudo fictício: sequência de 3 dias em risco hoje (25 de 60 min)
      const base = mockStudy(st, now);
      const mins = [0, 0, 15, 70, 0, 40, 65, 90, 10, 0, 61, 75, 64, 25];
      const unlocked = new Set(["first_lesson", "first_course", "streak_3", "first_module:programacao"]);
      st.studyStats = {
        ...base,
        todayWatchedMs: 25 * 60_000,
        streak: { current: 3, best: 3, todayMet: false, atRisk: true },
        totalWatchedMs: 545 * 60_000,
        xp: 905,
        level: 4,
        levelXp: 600,
        nextLevelXp: 1000,
        recentDays: base.recentDays.map((d, i) => ({ ...d, watchedMs: mins[i] * 60_000, goalMet: mins[i] >= 60 })),
        achievements: base.achievements.map((a) => (unlocked.has(a.id) ? { ...a, unlockedAtMs: now - 864e5, day: base.recentDays[12].day } : a)),
      };
    }
  }, [browser, offline, conta, progresso]);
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
