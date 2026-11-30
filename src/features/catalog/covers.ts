// Capas dos cursos — PONTO ÚNICO de resolução da imagem de cada curso (Etapa 6.5).
//
// Capas definitivas ("Sinal Humano"): arquivos em `src/covers/`, nomeados SÓ pelo código do curso —
// `xf-001.webp` … `xf-080.webp`, e `xf-031b.webp` para o 2º curso de número 31. Nunca título nem
// id do Drive no nome (o repositório é público). O código vem do número do curso + `ordinal`
// (ordem entre cursos visíveis com o mesmo número, calculada no backend): ordinal 2 → sufixo "b".
// O Vite inclui no app só os arquivos que existem (`import.meta.glob` não falha com pasta vazia).
//
// Ordem de resolução:
//   1. capa definitiva do curso, se o arquivo existir;
//   2. TRANSIÇÃO: enquanto NENHUMA capa definitiva existir, a imagem provisória local da Etapa 5.4
//      (`assets/capa-provisoria.jpg`, de terceiros, FORA do git) — para o app não ficar todo cinza;
//   3. bloco neutro (`bg-surface-raised`), decorativo, no mesmo lugar.
// Assim que a primeira capa definitiva entra, a provisória deixa de ser usada: curso sem arquivo
// mostra o bloco neutro (nunca a imagem de outro curso).
import type { CourseCard } from "../../lib/ipc";
import { COVER_FOCUS } from "./cover-focus";

export type Cover = {
  /** URL da imagem, ou `null` quando não há imagem disponível (bloco neutro). */
  src: string | null;
  /** Enquadramento no recorte 16:9 do card (CSS `object-position`): mantém o ponto focal à vista. */
  position: string;
  /** Enquadramento no recorte largo do hero. */
  heroPosition: string;
  /** Código da capa definitiva usada (ex.: "xf-031b"), ou `null`. */
  code: string | null;
};

export type CoverCourse = Pick<CourseCard, "driveId" | "number" | "ordinal">;

/** Nome válido de arquivo de capa: código + extensão de imagem. Nada além disso. */
export const COVER_FILE = /^xf-(\d{3})([b-z])?\.(avif|webp|jpe?g|png)$/i;

const definitiveFiles = import.meta.glob<string>("../../covers/*.{avif,webp,jpg,jpeg,png}", { eager: true, query: "?url", import: "default" });
const provisionalFile = import.meta.glob<string>("../../../assets/capa-provisoria.jpg", { eager: true, query: "?url", import: "default" });

/** Primeira URL encontrada pelo glob, ou `null` se o arquivo não estiver presente. */
export function firstAsset(found: Record<string, string>): string | null {
  return Object.values(found)[0] ?? null;
}

/** Índice código → URL a partir do resultado do glob (nomes fora do padrão são ignorados). */
export function indexCovers(found: Record<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [path, url] of Object.entries(found)) {
    const name = path.split("/").pop() ?? "";
    const m = COVER_FILE.exec(name);
    if (m) out.set(`xf-${m[1]}${(m[2] ?? "").toLowerCase()}`, url);
  }
  return out;
}

/** Código da capa do curso: número 1–999 → "xf-NNN", com "b", "c"… a partir do 2º repetido. */
export function coverCode(c: Pick<CourseCard, "number"> & { ordinal?: number }): string | null {
  const raw = c.number?.trim() ?? "";
  if (!/^\d{1,3}$/.test(raw)) return null;
  const n = Number(raw);
  if (n < 1) return null;
  const ord = Math.max(1, Math.floor(c.ordinal ?? 1));
  if (ord > 25) return null;
  return `xf-${String(n).padStart(3, "0")}${ord > 1 ? String.fromCharCode(96 + ord) : ""}`;
}

/** Imagem provisória compartilhada (retrato 9:16): o foco (rosto e mão) fica em ~38% da altura. */
export const PROVISIONAL_COVER: Cover = { src: firstAsset(provisionalFile), position: "50% 38%", heroPosition: "50% 32%", code: null };
export const NEUTRAL_COVER: Cover = { src: null, position: "50% 50%", heroPosition: "50% 50%", code: null };
/** Enquadramento padrão das capas definitivas (16:9, rosto no terço superior). */
export const DEFAULT_FOCUS = { position: "50% 40%", heroPosition: "50% 35%" };

export const DEFINITIVE_COVERS = indexCovers(definitiveFiles);

/** Regra de resolução (pura, testável com qualquer conjunto de arquivos). */
export function resolveCover(course: CoverCourse, definitive: ReadonlyMap<string, string>, provisional: Cover): Cover {
  const code = coverCode(course);
  const src = code ? definitive.get(code) : undefined;
  if (code && src) {
    const f = COVER_FOCUS[code] ?? DEFAULT_FOCUS;
    return { src, position: f.position, heroPosition: f.heroPosition, code };
  }
  if (definitive.size === 0 && provisional.src) return provisional;
  return NEUTRAL_COVER;
}

/** Capa de um curso. */
export function coverFor(course: CoverCourse): Cover {
  return resolveCover(course, DEFINITIVE_COVERS, PROVISIONAL_COVER);
}
