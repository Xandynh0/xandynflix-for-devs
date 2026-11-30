import { coverFor, type CoverCourse } from "./covers";

/**
 * Capa do curso em 16:9. A imagem é decorativa (`alt=""`): o título do curso já é texto no card.
 * Recorte por `object-fit: cover` com o ponto focal definido em `covers.ts`; sem filtros nem efeitos.
 * Sem imagem disponível (`src` nulo): bloco neutro na mesma área, também decorativo.
 */
export function CourseCover({ course, className = "", fill = false }: { course: CoverCourse; className?: string; fill?: boolean }) {
  const cover = coverFor(course);
  // `fill`: ocupa toda a área do pai (que precisa ter posição e tamanho), sem a proporção 16:9 fixa.
  return (
    <span className={`${fill ? "absolute inset-0" : "relative aspect-video"} block overflow-hidden bg-surface ${className}`}>
      {cover.src ? (
        <img
          src={cover.src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          data-course-cover=""
          data-cover-code={cover.code ?? undefined}
          className="absolute inset-0 size-full object-cover"
          style={{ objectPosition: cover.position }}
        />
      ) : (
        <span aria-hidden="true" data-course-cover="" data-cover-fallback="" className="absolute inset-0 bg-surface-raised" />
      )}
    </span>
  );
}
