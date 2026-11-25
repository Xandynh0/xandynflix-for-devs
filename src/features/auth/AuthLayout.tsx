import type { ReactNode } from "react";
import { Wordmark } from "../../components/ui/Wordmark";

/**
 * Moldura das telas antes do login. Duas metades:
 *   esquerda — marca, manchete em Archivo expandida e os princípios do app, sobre o marinho;
 *   direita  — campo de azul elétrico em altura total com o cartão de ação (bloco grande de marca).
 * As duas metades ficam lado a lado desde 768 px: na janela mínima (960 × 600) o cartão com a ação
 * principal aparece sem rolar. Abaixo disso empilham e o azul vira uma faixa atrás do cartão.
 */
export function AuthLayout({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto bg-canvas">
      <div className="grid min-h-full grid-cols-1 md:grid-cols-[1.1fr_1fr] xl:grid-cols-[1.15fr_1fr]">
        <section className="flex flex-col justify-center px-10 py-10 animate-fade-up xl:px-20 xl:py-14">
          <Wordmark className="text-[30px]" />
          <h1 className="font-display mt-8 max-w-xl text-display-lg text-fg xl:mt-12 xl:text-display-xl">
            Seus cursos.
            <br />
            <span className="mt-2 inline-block bg-brand px-3 pb-1.5 pt-1 text-brand-fg">No seu ritmo.</span>
          </h1>
          <p className="mt-6 max-w-md text-body text-fg-muted xl:mt-8">
            Sua biblioteca do Google Drive vira uma plataforma de estudos: catálogo, player integrado e progresso salvo
            automaticamente — sem copiar os cursos para o computador.
          </p>
          {aside}
        </section>
        <section className="relative flex flex-col justify-center bg-brand px-8 py-10 xl:px-16 xl:py-14">
          <div className="animate-fade-up [animation-delay:80ms]">{children}</div>
          <p className="font-data mx-auto mt-8 w-full max-w-md text-micro uppercase text-brand-fg">Somente leitura · Google Drive</p>
        </section>
      </div>
    </div>
  );
}

/** Princípio do app: índice em mono amarelo, ícone, título e explicação. Use dentro de <ol>. */
export function Feature({ index, icon, title, text }: { index: string; icon: ReactNode; title: string; text: string }) {
  return (
    <li className="grid grid-cols-[2.25rem_1.5rem_1fr] items-start gap-x-3 border-t border-border py-4">
      <span className="font-data pt-0.5 text-meta text-accent">{index}</span>
      <span className="pt-px text-fg-subtle">{icon}</span>
      <span>
        <span className="block text-[15px] font-bold text-fg">{title}</span>
        <span className="mt-0.5 block text-sm text-fg-muted">{text}</span>
      </span>
    </li>
  );
}

/** Cartão de ação sobre o campo azul: fundo marinho, sem borda, rótulo em mono e título expandido. */
export function AuthCard({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md bg-canvas p-8 shadow-bar">
      <p className="font-data text-micro uppercase text-fg-subtle">{eyebrow}</p>
      <h2 className="font-display mt-3 text-[28px] leading-[1.05] tracking-[-0.02em] text-fg">{title}</h2>
      {children}
    </div>
  );
}
