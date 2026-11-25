/**
 * Logo tipográfico PROVISÓRIO do XandynFlix (Etapa 5). Uma identidade definitiva pode substituí-lo
 * depois sem mudar quem o usa: o tamanho vem da classe de texto (`text-xl`, `text-[20px]`...).
 *
 *   XANDYN[FLIX]  — Archivo expandida em maiúsculas; "FLIX" num bloco amarelo com texto marinho,
 *                   a mesma linguagem do item ativo e da barra de assinatura.
 *   compact       — "X[F]", para espaços pequenos.
 */
export function Wordmark({ className = "text-xl", compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      role="img"
      aria-label="XandynFlix"
      className={`font-display inline-flex select-none items-center uppercase leading-none tracking-[-0.02em] [font-stretch:112%] ${className}`}
    >
      <span aria-hidden="true" className="text-fg">
        {compact ? "X" : "Xandyn"}
      </span>
      <span aria-hidden="true" className="ml-[0.1em] bg-accent px-[0.16em] pb-[0.06em] pt-[0.1em] text-accent-fg">
        {compact ? "F" : "Flix"}
      </span>
    </span>
  );
}
