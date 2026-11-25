// Textos em linguagem simples para as categorias e os motivos de pendência.
// As categorias correspondem 1:1 às calculadas no backend a partir dos códigos do classificador.
import type { PendingCategory, PendingItem } from "../../lib/ipc";

export const CATEGORY_ORDER: PendingCategory[] = ["unknown", "empty_or_aux", "material", "structure", "numbering"];

export const CATEGORY: Record<PendingCategory, { title: string; description: string }> = {
  unknown: { title: "Itens desconhecidos", description: "Arquivos que nenhuma regra reconhece." },
  empty_or_aux: { title: "Pastas vazias ou auxiliares", description: "Pastas sem vídeos. Ficam ocultas da biblioteca." },
  material: {
    title: "Materiais sem associação segura",
    description: "Arquivos que não puderam ser ligados com segurança a uma aula ou módulo.",
  },
  structure: { title: "Estruturas ambíguas", description: "Itens em posições que a organização em cursos não explica." },
  numbering: { title: "Numeração incompatível", description: "A numeração do nome contradiz a pasta em que o item está." },
};

/** Explicação de cada código de bloqueio (os únicos que geram pendência). */
export function explain(code: string, item: Pick<PendingItem, "role" | "kind">): string | null {
  switch (code) {
    case "NO_MEDIA":
      return "A pasta não tem vídeos em nenhum nível, por isso ficou fora da biblioteca.";
    case "EMPTY_FOLDER":
      return "A pasta está vazia.";
    case "UNKNOWN_EXTENSION":
      return "O tipo deste arquivo não foi reconhecido.";
    case "SHORTCUT_NOT_FOLLOWED":
      return "É um atalho do Drive. Atalhos não são seguidos na sincronização.";
    case "AMBIGUOUS_ATTACHMENT":
      return "O material poderia pertencer a mais de uma aula, então não foi anexado a nenhuma.";
    case "AMBIGUOUS_PARENT":
      return item.kind === "folder"
        ? "Pasta sem vídeos cujo nome não indica uma pasta de materiais."
        : "Está numa pasta que não é curso, módulo nem pasta de materiais reconhecida.";
    case "UNEXPECTED_DEPTH":
      return "Vídeo fora de qualquer curso (por exemplo, solto na pasta da biblioteca).";
    case "NUMBER_PREFIX_MISMATCH":
      return "A numeração do nome não corresponde ao módulo ou curso em que o item está.";
    default:
      return null; // códigos positivos/informativos não explicam a pendência
  }
}

const KIND: Record<string, string> = {
  folder: "Pasta",
  video: "Vídeo",
  pdf: "PDF",
  text: "Texto",
  shortcut: "Atalho",
  office: "Documento",
  google_native: "Documento",
  image: "Imagem",
  subtitle: "Legenda",
  archive: "Compactado",
  html: "Página",
  audio: "Áudio",
};
export const kindLabel = (kind: string) => KIND[kind] ?? "Arquivo";

export const BAND_LABEL: Record<PendingItem["band"], string> = { low: "Confiança baixa", medium: "Confiança média", high: "Confiança alta" };
