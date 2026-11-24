import { Link } from "react-router";
import { DriveIcon } from "../../components/ui/icons";
import { useAuthStatus } from "../auth/useAuth";

export function HomePage() {
  const { data } = useAuthStatus();
  const firstName = data?.state === "signed_in" ? data.account.name?.split(" ")[0] : null;

  return (
    <div className="animate-fade-up">
      <section className="relative overflow-hidden border-b border-border bg-hero px-10 pb-12 pt-14">
        <p className="text-sm font-semibold uppercase tracking-[0.14em] text-fg-subtle">
          {firstName ? `Olá, ${firstName}` : "Bem-vindo"}
        </p>
        <h1 className="mt-3 max-w-2xl text-4xl font-extrabold leading-tight tracking-[-0.03em]">
          Sua biblioteca está quase pronta.
        </h1>
        <p className="mt-3 max-w-xl text-base text-fg-muted">
          A conta Google está conectada. O próximo passo é escolher as pastas de cursos do Drive para montar o catálogo.
        </p>
        <div className="mt-7 inline-flex items-center gap-3 rounded-md border border-border bg-surface/70 px-4 py-3 text-sm text-fg-muted">
          <DriveIcon className="text-accent" />
          Seleção de pastas e sincronização chegam na próxima versão.
        </div>
      </section>

      <Row title="Continue estudando" count={4} wide />
      <Row title="Meus cursos" count={6} />

      <p className="px-10 pb-12 text-sm text-fg-subtle">
        Ajuste o cache de vídeo e a conta em{" "}
        <Link className="font-semibold text-fg-muted underline-offset-4 hover:text-fg hover:underline" to="/configuracoes">
          Configurações
        </Link>
        .
      </p>
    </div>
  );
}

/** Prévia do catálogo (esqueleto) — os cartões reais entram com a sincronização. */
function Row({ title, count, wide }: { title: string; count: number; wide?: boolean }) {
  return (
    <section className="px-10 pt-10" aria-label={title}>
      <h2 className="text-lg font-bold tracking-[-0.01em] text-fg-muted">{title}</h2>
      <div className={`mt-4 grid gap-4 ${wide ? "grid-cols-4" : "grid-cols-6"}`} aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="overflow-hidden rounded-lg border border-border bg-surface">
            <div className={`skeleton ${wide ? "aspect-video" : "aspect-[3/4]"}`} />
            <div className="space-y-2 p-3">
              <div className="skeleton h-3 w-3/4 rounded-sm" />
              <div className="skeleton h-2.5 w-1/2 rounded-sm" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
