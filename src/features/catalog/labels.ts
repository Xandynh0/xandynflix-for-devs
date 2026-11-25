// Rótulos de exibição. Marcadores (tags) são INFORMATIVOS e não são tipos de conteúdo.
export const TAG_LABEL: Record<string, string> = { challenge: "Desafio", project: "Projeto", exercise: "Exercício" };

export const MATERIAL_LABEL: Record<string, string> = {
  pdf: "PDF",
  document: "Documento",
  code: "Código",
  archive: "Compactado",
  image: "Imagem",
  subtitle: "Legenda",
  page: "Página",
  audio: "Áudio",
  other: "Arquivo",
};

export const plural = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;
