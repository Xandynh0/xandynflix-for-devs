import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type AuthStatus } from "../../lib/ipc";

export const authKey = ["auth"] as const;

export function useAuthStatus() {
  return useQuery({ queryKey: authKey, queryFn: api.authStatus, staleTime: Infinity, retry: false });
}

/** Mutação que, ao concluir, substitui o status de autenticação em cache. */
function useAuthMutation<V = void>(fn: (v: V) => Promise<AuthStatus>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (status) => {
      qc.setQueryData(authKey, status);
      if (status.state !== "signed_in") qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth" });
    },
  });
}

export const useLogin = () => useAuthMutation(() => api.login());
export const useLogout = () => useAuthMutation(() => api.logout());
export const useReconnect = () => useAuthMutation(() => api.reconnect());
export const useImportClientConfig = () => useAuthMutation((path: string) => api.importClientConfig(path));
