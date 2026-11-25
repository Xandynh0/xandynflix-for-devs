// Capas dos cursos — PONTO ÚNICO de resolução da imagem de cada curso.
//
// Provisório (Etapa 5.4): todos os cursos usam a mesma imagem, `assets/capa-provisoria.jpg`.
// Essa imagem é de TERCEIROS e fica FORA do git (`assets/` está no .gitignore). Por isso ela é
// procurada de forma opcional: `import.meta.glob` não falha quando o arquivo não existe (clone limpo,
// CI) — nesse caso `src` é `null` e quem exibe a capa mostra um bloco neutro.
// Quando existe, o empacotador (Vite) a inclui no app uma única vez (CSP `img-src 'self'`).
//
// Para as capas individuais, basta trocar a implementação de `coverFor` — quem exibe capas não muda.
import type { CourseCard } from "../../lib/ipc";

export type Cover = {
  /** URL da imagem, ou `null` quando não há imagem disponível (bloco neutro). */
  src: string | null;
  /** Enquadramento no recorte 16:9 do card (CSS `object-position`): mantém o ponto focal à vista. */
  position: string;
  /** Enquadramento no recorte largo do hero (Etapa 5.5). */
  heroPosition: string;
};

const provisionalFile = import.meta.glob<string>("../../../assets/capa-provisoria.jpg", { eager: true, query: "?url", import: "default" });

/** Primeira URL encontrada pelo glob, ou `null` se o arquivo não estiver presente. */
export function firstAsset(found: Record<string, string>): string | null {
  return Object.values(found)[0] ?? null;
}

/** Imagem provisória compartilhada (retrato 9:16): o foco (rosto e mão) fica em ~38% da altura. */
export const PROVISIONAL_COVER: Cover = { src: firstAsset(provisionalFile), position: "50% 38%", heroPosition: "50% 32%" };

/** Capa de um curso. Hoje: a mesma imagem provisória para todos (ou o bloco neutro, sem imagem). */
export function coverFor(_course: Pick<CourseCard, "driveId">): Cover {
  return PROVISIONAL_COVER;
}
