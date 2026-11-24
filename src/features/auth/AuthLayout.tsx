import type { ReactNode } from "react";
import { Wordmark } from "../../components/ui/Wordmark";

/** Moldura das telas antes do login: fundo com gradiente da marca e cartão central. */
export function AuthLayout({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="relative h-full overflow-y-auto bg-canvas bg-hero">
      <div className="mx-auto grid min-h-full max-w-6xl grid-cols-1 items-center gap-16 px-10 py-16 lg:grid-cols-[1.1fr_1fr]">
        <section className="animate-fade-up">
          <Wordmark className="text-4xl" />
          <h1 className="mt-10 max-w-xl text-5xl font-extrabold leading-[1.05] tracking-[-0.035em] text-fg">
            Seus cursos.
            <br />
            <span className="text-fg-muted">No seu ritmo.</span>
          </h1>
          <p className="mt-6 max-w-md text-base leading-relaxed text-fg-muted">
            Sua biblioteca do Google Drive vira uma plataforma de estudos: catálogo, player integrado e progresso salvo
            automaticamente — sem copiar os cursos para o computador.
          </p>
          {aside}
        </section>
        <section className="animate-fade-up [animation-delay:80ms]">{children}</section>
      </div>
    </div>
  );
}

export function Feature({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <li className="flex gap-3.5">
      <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-md border border-border bg-surface text-fg-muted">
        {icon}
      </span>
      <span>
        <span className="block text-sm font-semibold text-fg">{title}</span>
        <span className="block text-sm text-fg-subtle">{text}</span>
      </span>
    </li>
  );
}
