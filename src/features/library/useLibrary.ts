import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api, onSyncEvents, type LibraryView, type SyncFinished } from "../../lib/ipc";
import { authKey } from "../auth/useAuth";

export const libraryKey = ["library"] as const;
export const foldersKey = ["library", "folders"] as const;
export const historyKey = ["library", "history"] as const;
/** Resultado da última sincronização concluída nesta sessão (para o painel de resultado). */
export const lastResultKey = ["library", "lastResult"] as const;

export const useLibrary = () => useQuery({ queryKey: libraryKey, queryFn: api.library });
export const useLibraryFolders = (enabled: boolean) =>
  useQuery({ queryKey: foldersKey, queryFn: api.libraryFolders, enabled });
export const useSyncHistory = () => useQuery({ queryKey: historyKey, queryFn: () => api.syncHistory(10) });

export function useLastResult() {
  return useQuery<SyncFinished | null>({ queryKey: lastResultKey, queryFn: () => null, staleTime: Infinity, gcTime: Infinity });
}

/** Mantém o cache em dia com os eventos de sincronização. Montar uma vez (AppShell). */
export function useSyncEvents() {
  const qc = useQueryClient();
  useEffect(
    () =>
      onSyncEvents({
        progress: (p) => qc.setQueryData<LibraryView>(libraryKey, (old) => (old ? { ...old, running: p } : old)),
        finished: (f) => {
          qc.setQueryData(lastResultKey, f);
          qc.setQueryData<LibraryView>(libraryKey, (old) => (old ? { ...old, running: null } : old));
          void qc.invalidateQueries({ queryKey: ["library"], predicate: (q) => q.queryKey[1] !== "lastResult" });
          // a classificação local roda antes deste evento: catálogo e estrutura já estão atualizados
          void qc.invalidateQueries({ queryKey: ["catalog"] });
          void qc.invalidateQueries({ queryKey: ["drive"] });
          if (f.error?.code === "signed_out") void qc.invalidateQueries({ queryKey: authKey });
        },
      }),
    [qc],
  );
}

export function useStartSync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (mode: "full" | "incremental") => api.syncStart(mode),
    onMutate: () => qc.setQueryData(lastResultKey, null),
    onSuccess: () => qc.invalidateQueries({ queryKey: libraryKey, exact: true }),
  });
}

export const useCancelSync = () => useMutation({ mutationFn: api.syncCancel });

/** Define a raiz e já inicia a primeira sincronização (ação explícita do usuário). */
export function useChooseRoot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (driveId: string) => {
      const view = await api.setRoot(driveId);
      qc.setQueryData(libraryKey, view);
      qc.setQueryData(lastResultKey, null);
      await api.syncStart("full");
      return view;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["library"], predicate: (q) => q.queryKey[1] !== "lastResult" }),
  });
}
