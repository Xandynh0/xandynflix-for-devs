// Organização do conhecimento (Etapa 7) — modelo de trilhas.
//
// Cada curso é referenciado SOMENTE pelo código XF (ex.: "XF-053", "XF-031B"), o mesmo das capas:
// número do curso + ordinal entre cursos de mesmo número (calculado no backend). Nada de títulos
// nem ids do Drive no repositório (público). O título exibido vem do catálogo em tempo de execução.
//
// Vocabulário aprovado (vale para todas as trilhas):
// - etapa obrigatória: conta para concluir a trilha;
// - alternativa: caminhos equivalentes para a mesma etapa — concluir UM basta;
// - ordem livre: etapas vizinhas do mesmo grupo podem ser feitas em qualquer ordem (cada uma
//   continua sendo uma etapa; não há dependência entre elas);
// - complementar: aprofundamento opcional, não conta nem bloqueia;
// - pré-requisito técnico: dependência real de conteúdo (sempre ANTES na trilha, ou lacuna externa);
// - conhecimento exigido: um conhecimento (não um curso) que o curso pressupõe; indica quais
//   cursos o atendem. Não bloqueia;
// - precedência de curadoria: ordem pedagógica decidida, sem dependência técnica comprovada;
// - recomendado: ajuda, mas não é obrigatório.
// O papel (obrigatório/complementar) pertence à TRILHA, não ao curso. O NÍVEL pertence ao curso
// (`courses.ts`), igual em todas as trilhas.
import type { AreaId } from "./areas";

export type Level = "iniciante" | "intermediario" | "avancado";

/** Requisito: um curso entre vários ("XF-063 ou XF-064") ou um texto livre (lacuna externa). */
export type Req = { anyOf: string[]; note?: string } | { text: string };

/** Conhecimento que o curso pressupõe e os cursos do catálogo que o atendem. */
export type KnowledgeReq = { knowledge: string; satisfiedBy: string[] };

export type CourseEntry = {
  code: string;
  technical?: Req[];
  knowledge?: KnowledgeReq[];
  precedence?: Req[];
  recommended?: Req[];
  /** Por que o curso está nesta posição (texto curto, sem títulos de cursos). */
  why?: string;
  /** Etapa dispensável para quem já domina o conteúdo (ex.: XF-031B). */
  skippable?: boolean;
};

export type Path = { label?: string; courses: CourseEntry[] };

export type Step = {
  /** Nome curto da etapa (ex.: "HTML/CSS"). */
  label: string;
  /** Um caminho = sequência fixa; dois ou mais = alternativas (concluir um basta). */
  paths: Path[];
  /**
   * Etapas VIZINHAS com o mesmo valor podem ser feitas em qualquer ordem. Cada uma continua sendo
   * uma etapa (a contagem não muda); nenhuma depende da outra — todas dependem só da etapa anterior
   * ao grupo, e a etapa seguinte vem depois do grupo inteiro.
   */
  freeOrderGroup?: string;
};

export type WarningKind = "ausente" | "parcial" | "nao_confirmado" | "informativo";

export type TrailWarning = {
  kind: WarningKind;
  text: string;
  /** Onde aparece: resumo da trilha, antes/na etapa (índice 0-based) ou num complementar (código). */
  at: { summary: true } | { step: number; position?: "before" | "in" } | { complement: string };
};

export type Complement = CourseEntry & { when: string };

export type Trail = {
  slug: string;
  name: string;
  /** Área de conhecimento da trilha (Explorar agrupa por ela). */
  area: AreaId;
  objective: string;
  /** Conhecimento esperado de quem começa, quando a curadoria definiu. */
  entry?: string;
  status: "com_lacunas";
  /** Regra de conclusão, em texto aprovado. */
  completion: string;
  steps: Step[];
  complements: Complement[];
  warnings: TrailWarning[];
};

export const LEVEL_LABEL: Record<Level, string> = { iniciante: "Iniciante", intermediario: "Intermediário", avancado: "Avançado" };
export const STATUS_LABEL: Record<Trail["status"], string> = { com_lacunas: "Com lacunas" };
export const WARNING_LABEL: Record<WarningKind, string> = {
  ausente: "Conteúdo ausente",
  parcial: "Conteúdo parcial",
  nao_confirmado: "Conteúdo não confirmado",
  informativo: "Informativo",
};

/** Formato de código válido: XF-001…XF-999, com sufixo opcional (XF-031B). */
export const CODE = /^XF-\d{3}[B-Z]?$/;

/** "XF-031B" → "xf-031b" (mesma chave de `coverCode`). */
export const codeKey = (code: string) => code.toLowerCase();

/** "xf-031b" → "XF-031B". */
export const codeLabel = (key: string) => key.toUpperCase();

/** Todas as entradas obrigatórias (de todos os caminhos), na ordem. */
export function requiredEntries(t: Trail): CourseEntry[] {
  return t.steps.flatMap((s) => s.paths.flatMap((p) => p.courses));
}

/** Códigos usados pela trilha (obrigatórios e complementares), sem repetição. */
export function trailCodes(t: Trail): string[] {
  return [...new Set([...requiredEntries(t).map((c) => c.code), ...t.complements.map((c) => c.code)])];
}

/** Todos os códigos citados por um curso como requisito (técnico, conhecimento, precedência, recomendado). */
export function reqCodes(e: CourseEntry): string[] {
  const any = [...(e.technical ?? []), ...(e.precedence ?? []), ...(e.recommended ?? [])].flatMap((r) => ("anyOf" in r ? r.anyOf : []));
  return [...any, ...(e.knowledge ?? []).flatMap((k) => k.satisfiedBy)];
}

export type RoleInTrail = { trail: Trail; role: "obrigatorio" | "alternativa" | "complementar"; step?: number };

/**
 * Papel de um curso em uma trilha. Um curso pode ser obrigatório num caminho alternativo E
 * complementar para quem fez o outro caminho (ex.: XF-024 no Front-End) — devolve todos.
 */
export function rolesIn(t: Trail, code: string): RoleInTrail[] {
  const out: RoleInTrail[] = [];
  t.steps.forEach((s, i) => {
    if (s.paths.some((p) => p.courses.some((c) => c.code === code))) out.push({ trail: t, role: s.paths.length > 1 ? "alternativa" : "obrigatorio", step: i });
  });
  if (t.complements.some((c) => c.code === code)) out.push({ trail: t, role: "complementar" });
  return out;
}

/** Em quais OUTRAS trilhas o curso aparece (para o selo "também em"). */
export function sharedWith(all: Trail[], current: Trail, code: string): RoleInTrail[] {
  return all.filter((t) => t.slug !== current.slug).flatMap((t) => rolesIn(t, code));
}

/** Todas as trilhas em que o curso aparece, com o papel em cada uma ("Faz parte de"). */
export function partOf(all: Trail[], code: string): RoleInTrail[] {
  return all.flatMap((t) => rolesIn(t, code));
}

/**
 * Situação de um curso a partir do catálogo e do progresso REAL (resumo do backend):
 * - indisponivel: a pasta existe no Drive, mas foi ignorada por falta de vídeos (conteúdo incompleto);
 * - ausente: o código não está no catálogo atual (nem como pasta ignorada).
 */
export type CourseState = "nao_iniciado" | "em_andamento" | "concluido" | "indisponivel" | "ausente";

export type Summary = { lessons: number; completed: number; started: number };

export function courseState(available: boolean, s: Summary | undefined, unavailable = false): CourseState {
  if (!available) return unavailable ? "indisponivel" : "ausente";
  if (!s || s.started === 0) return "nao_iniciado";
  return s.lessons > 0 && s.completed >= s.lessons ? "concluido" : "em_andamento";
}

/** Uma etapa está concluída quando algum caminho está inteiro concluído (nada sem progresso real). */
export function stepDone(s: Step, state: (code: string) => CourseState): boolean {
  return s.paths.some((p) => p.courses.every((c) => state(c.code) === "concluido"));
}

/**
 * Etapas concluídas: etapa com um caminho = todos os cursos concluídos; com alternativas =
 * algum caminho inteiro concluído. Cada etapa conta sozinha (inclusive dentro de um grupo de
 * ordem livre: concluir só a 2ª etapa do grupo já conta).
 */
export function stepsDone(t: Trail, state: (code: string) => CourseState): number {
  return t.steps.filter((s) => stepDone(s, state)).length;
}

export const trailComplete = (t: Trail, state: (code: string) => CourseState) => stepsDone(t, state) === t.steps.length;

/** Grupos de ordem livre: índices das etapas de cada grupo (na ordem). */
export function freeOrderGroups(t: Trail): Map<string, number[]> {
  const out = new Map<string, number[]>();
  t.steps.forEach((s, i) => {
    if (s.freeOrderGroup) out.set(s.freeOrderGroup, [...(out.get(s.freeOrderGroup) ?? []), i]);
  });
  return out;
}

/**
 * Blocos do percurso, na ordem: cada bloco é uma etapa sozinha ou um grupo de ordem livre
 * (etapas vizinhas exibidas lado a lado, "Em qualquer ordem").
 */
export function stepBlocks(t: Trail): { group: string | null; steps: number[] }[] {
  const out: { group: string | null; steps: number[] }[] = [];
  t.steps.forEach((s, i) => {
    const last = out[out.length - 1];
    if (s.freeOrderGroup && last?.group === s.freeOrderGroup) last.steps.push(i);
    else out.push({ group: s.freeOrderGroup ?? null, steps: [i] });
  });
  return out;
}

/**
 * Próximos cursos sugeridos (faixa "Sua trilha"): o primeiro bloco ainda não concluído.
 * - etapa simples: o primeiro curso não concluído do caminho;
 * - grupo de ordem livre: um curso de cada etapa pendente do grupo, sem preferência;
 * - caminhos alternativos: o caminho já iniciado; se nenhum foi iniciado, `choose` = true
 *   ("Escolha um caminho") e os primeiros cursos de cada caminho.
 */
export function nextUp(t: Trail, state: (code: string) => CourseState): { step: number; codes: string[]; choose: boolean } | null {
  for (const b of stepBlocks(t)) {
    const pending = b.steps.filter((i) => !stepDone(t.steps[i], state));
    if (!pending.length) continue;
    const codes: string[] = [];
    let choose = false;
    for (const i of pending) {
      const s = t.steps[i];
      const firstOpen = (p: Path) => p.courses.find((c) => state(c.code) !== "concluido")?.code;
      if (s.paths.length === 1) {
        const c = firstOpen(s.paths[0]);
        if (c) codes.push(c);
        continue;
      }
      const started = s.paths.find((p) => p.courses.some((c) => state(c.code) === "concluido" || state(c.code) === "em_andamento"));
      if (started) {
        const c = firstOpen(started);
        if (c) codes.push(c);
      } else {
        choose = true;
        for (const p of s.paths) {
          const c = firstOpen(p);
          if (c) codes.push(c);
        }
      }
    }
    return { step: pending[0], codes, choose };
  }
  return null;
}
