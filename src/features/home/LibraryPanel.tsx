import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronRightIcon } from "../../components/ui/icons";
import { Eyebrow, Tag } from "../../components/ui/Surface";
import { formatBytes, formatDuration, formatNumber } from "../../lib/format";
import type { Totals } from "../../lib/ipc";
import { usePending } from "../review/ReviewPage";

/**
 * "Sua biblioteca": nome da biblioteca (h1 da página), métricas REAIS e atalhos.
 * A sincronização (estado e ação) NÃO fica aqui — está só na barra superior.
 * Um único bloco no DOM; a forma vem da própria largura (container query):
 *   coluna (< 24rem, ao lado do hero em telas largas) → empilhado, métricas em 2×2;
 *   faixa  (≥ 24rem, abaixo do hero)                  → linha densa: nome · métricas · atalhos.
 */
export function LibraryPanel({
  name,
  courses,
  totals,
  onChangeFolder,
  changeDisabled,
}: {
  name: string;
  courses: number | null;
  totals: Totals | null;
  onChangeFolder: () => void;
  changeDisabled: boolean;
}) {
  const pending = usePending().data?.length ?? 0;
  const dash = "—";

  return (
    <section aria-labelledby="library-name" className="@container border border-border bg-surface">
      <div className="flex flex-col @sm:flex-row @sm:flex-wrap @sm:items-center @sm:gap-x-8 @sm:gap-y-3 @sm:px-6 @sm:py-3.5">
        <div className="min-w-0 px-6 pt-6 @sm:max-w-56 @sm:p-0">
          <Eyebrow>Sua biblioteca</Eyebrow>
          <h1 id="library-name" className="font-display mt-1.5 truncate text-section text-fg @sm:text-[18px]" title={name}>
            {name}
          </h1>
        </div>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-6 pb-6 pt-5 @sm:flex @sm:gap-x-7 @sm:p-0">
          <Metric label="Cursos" value={courses != null ? formatNumber(courses) : dash} />
          <Metric label="Aulas" value={totals ? formatNumber(totals.videos) : dash} />
          <Metric label="Tamanho" value={totals ? formatBytes(totals.bytes) : dash} />
          <Metric label="Conteúdo" value={totals ? formatDuration(totals.durationMs) : dash} wide />
        </dl>

        <nav aria-label="Atalhos da biblioteca" className="border-t border-border @sm:ml-auto @sm:border-t-0">
          <ul className="divide-y divide-border @sm:flex @sm:items-center @sm:gap-x-6 @sm:divide-y-0">
            <li>
              <Link to="/estrutura" className={shortcut}>
                Ver estrutura do Drive
                <Chevron />
              </Link>
            </li>
            <li>
              <Link to="/revisao" className={shortcut}>
                Revisão
                {pending > 0 && <Tag tone="warning">{`${formatNumber(pending)} ${pending === 1 ? "pendente" : "pendentes"}`}</Tag>}
                <Chevron />
              </Link>
            </li>
            <li>
              <button type="button" onClick={onChangeFolder} disabled={changeDisabled} className={`${shortcut} w-full disabled:pointer-events-none disabled:text-fg-subtle`}>
                Trocar pasta
                <Chevron />
              </button>
            </li>
          </ul>
        </nav>
      </div>
    </section>
  );
}

function Metric({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? "col-span-2" : ""}`}>
      <dt className="font-data text-micro uppercase text-fg-subtle">{label}</dt>
      <dd className="font-display mt-1 whitespace-nowrap text-section tabular-nums text-fg @sm:text-[17px]">{value}</dd>
    </div>
  );
}

const Chevron = () => <ChevronRightIcon width={16} height={16} className="ml-auto text-fg-subtle @sm:hidden" />;

const shortcut =
  "group flex items-center gap-3 px-6 py-3 text-left text-sm font-bold text-fg-muted transition-fast hover:bg-surface-raised hover:text-fg @sm:gap-2 @sm:p-0 @sm:text-[13px] @sm:underline-offset-4 @sm:hover:bg-transparent @sm:hover:underline";
