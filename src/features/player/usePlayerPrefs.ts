import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, DEFAULT_PLAYER_PREFS, sanitizePlayerPrefs, type PlayerPrefs } from "../../lib/ipc";

const key = ["player", "prefs"] as const;
const SAVE_DELAY_MS = 400;

/**
 * Volume, mudo e velocidade (D3) — gravados em `settings` (`player_prefs`). Não é progresso.
 * O valor lido é validado antes de ser aplicado; falha na leitura → padrão.
 * Gravações em sequência (arrastar o volume) são agrupadas; ao sair, a pendente é gravada.
 */
export function usePlayerPrefs() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: key,
    queryFn: async () => sanitizePlayerPrefs(await api.playerPrefs()),
    staleTime: Infinity,
    retry: false,
  });
  const save = useMutation({ mutationFn: (p: PlayerPrefs) => api.setPlayerPrefs(p) });
  const pending = useRef<PlayerPrefs | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Escolha feita nesta tela: prevalece sobre uma leitura que ainda esteja em andamento.
  const [local, setLocal] = useState<PlayerPrefs | null>(null);
  const saveRef = useRef(save.mutate);
  saveRef.current = save.mutate;

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (pending.current) saveRef.current(pending.current);
    pending.current = null;
  }, []);

  const persist = useCallback(
    (p: PlayerPrefs) => {
      const clean = sanitizePlayerPrefs(p);
      setLocal(clean);
      qc.setQueryData(key, clean);
      pending.current = clean;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    [qc, flush],
  );

  useEffect(() => flush, [flush]);

  const prefs = local ?? q.data ?? (q.isError ? DEFAULT_PLAYER_PREFS : undefined);
  return { prefs, persist };
}
