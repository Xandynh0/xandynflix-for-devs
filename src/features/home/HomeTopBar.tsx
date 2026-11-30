import { Button } from "../../components/ui/Button";
import { SearchInput } from "../../components/ui/form";
import { RefreshIcon } from "../../components/ui/icons";
import { formatRelative } from "../../lib/format";
import { useCatalogParams } from "../catalog/useCatalogParams";

/**
 * Barra superior da página inicial: a busca (mesmo parâmetro `q` da URL; encontra cursos, trilhas
 * e áreas) e — ÚNICO lugar da página — o estado e a ação de sincronização.
 */
export function HomeTopBar({
  searchable,
  lastSuccessAt,
  syncing,
  syncDisabled,
  onSync,
}: {
  searchable: boolean;
  lastSuccessAt: string | null | undefined;
  syncing: boolean;
  syncDisabled: boolean;
  onSync: () => void;
}) {
  const { q, setQuery } = useCatalogParams();
  return (
    <div className="flex items-center gap-x-6 border-b border-border px-10 py-3">
      {searchable && (
        <SearchInput
          aria-label="Buscar cursos, trilhas e áreas"
          placeholder="Buscar cursos, trilhas e áreas…"
          value={q}
          onChange={(e) => setQuery(e.target.value)}
          className="min-w-0 max-w-xl flex-1"
        />
      )}
      <div className="ml-auto flex shrink-0 items-center gap-4">
        <p className="font-data whitespace-nowrap text-right text-micro uppercase text-fg-subtle">
          {lastSuccessAt ? (
            <>
              {/* Rótulo completo em janelas largas; curto nas estreitas (mesma informação). */}
              <span className="hidden xl:inline">Última sincronização </span>
              <span className="xl:hidden">Sincronizado </span>
              <span className="text-fg-muted">{formatRelative(lastSuccessAt)}</span>
            </>
          ) : (
            "Ainda não sincronizada"
          )}
        </p>
        <Button variant="primary" icon={<RefreshIcon width={18} height={18} />} loading={syncing} disabled={syncDisabled} onClick={onSync}>
          Sincronizar agora
        </Button>
      </div>
    </div>
  );
}
