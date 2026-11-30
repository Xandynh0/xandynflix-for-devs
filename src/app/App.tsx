import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { ProgressPage } from "../features/progress/ProgressPage";
import { AreaPage } from "../features/explore/AreaPage";
import { ExplorePage } from "../features/explore/ExplorePage";
import { TrailPage } from "../features/trails/TrailPage";
import { TrailsPage } from "../features/trails/TrailsPage";
import { HashRouter, Route, Routes } from "react-router";
import { AuthGate } from "../features/auth/AuthGate";
import { CoursePage } from "../features/catalog/CoursePage";
import { DriveStructurePage } from "../features/catalog/DriveStructurePage";
import { ReviewPage } from "../features/review/ReviewPage";
import { HomePage } from "../features/home/HomePage";
import { PlayerPage } from "../features/player/PlayerPage";
import { SettingsPage } from "../features/settings/SettingsPage";
import { AppShell } from "./AppShell";

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } });
}

// Páginas de desenvolvimento (/dev/ui, /dev/capas). `import.meta.env.DEV` é `false` no build de
// produção: o ramo e o import dinâmico são eliminados — o código não entra no app empacotado.
const DevPages = import.meta.env.DEV ? lazy(() => import("../dev/DevPages")) : null;

// Hash router: as rotas funcionam com arquivos servidos localmente pelo Tauri.
// Roteador declarativo (sem loaders): os dados vêm do backend via React Query.
export function App({ queryClient }: { queryClient?: QueryClient }) {
  const [client] = useState(() => queryClient ?? makeQueryClient());
  return (
    <QueryClientProvider client={client}>
      <HashRouter>
        <Routes>
          {DevPages && (
            <Route
              path="dev/*"
              element={
                <Suspense fallback={null}>
                  <DevPages />
                </Suspense>
              }
            />
          )}
          <Route
            path="*"
            element={
              <AuthGate>
                <AppRoutes />
              </AuthGate>
            }
          />
        </Routes>
      </HashRouter>
    </QueryClientProvider>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="curso/:courseId" element={<CoursePage />} />
        <Route path="estrutura" element={<DriveStructurePage />} />
        <Route path="explorar" element={<ExplorePage />} />
        <Route path="areas/:areaId" element={<AreaPage />} />
        <Route path="trilhas" element={<TrailsPage />} />
        <Route path="trilhas/:slug" element={<TrailPage />} />
        <Route path="progresso" element={<ProgressPage />} />
        <Route path="revisao" element={<ReviewPage />} />
        <Route path="configuracoes" element={<SettingsPage />} />
      </Route>
      {/* Player em tela própria, sem a barra lateral */}
      <Route path="assistir/:courseId/:lessonId" element={<PlayerPage />} />
    </Routes>
  );
}
