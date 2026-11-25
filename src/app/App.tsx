import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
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

// Hash router: as rotas funcionam com arquivos servidos localmente pelo Tauri.
// Roteador declarativo (sem loaders): os dados vêm do backend via React Query.
export function App({ queryClient }: { queryClient?: QueryClient }) {
  const [client] = useState(() => queryClient ?? makeQueryClient());
  return (
    <QueryClientProvider client={client}>
      <AuthGate>
        <HashRouter>
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<HomePage />} />
              <Route path="curso/:courseId" element={<CoursePage />} />
              <Route path="estrutura" element={<DriveStructurePage />} />
              <Route path="revisao" element={<ReviewPage />} />
              <Route path="configuracoes" element={<SettingsPage />} />
            </Route>
            {/* Player em tela própria, sem a barra lateral */}
            <Route path="assistir/:courseId/:lessonId" element={<PlayerPage />} />
          </Routes>
        </HashRouter>
      </AuthGate>
    </QueryClientProvider>
  );
}
