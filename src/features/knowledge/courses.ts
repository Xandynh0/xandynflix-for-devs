// Classificação APROVADA dos 125 cursos do inventário (Etapa 7): área principal, subárea, áreas
// secundárias e nível. Somente códigos XF — os títulos vêm do catálogo em tempo de execução.
//
// - Classificação ≠ disponibilidade: um curso pode estar classificado e indisponível (pasta sem
//   vídeos no Drive). A disponibilidade vem do catálogo real (backend), nunca desta tabela.
// - Nível `null` = ainda não avaliado pela curadoria (nada é inventado para fechar a tabela).
// - Curso novo NÃO entra automaticamente: enquanto não estiver aqui, aparece como "Não classificado".
import type { AreaId } from "./areas";
import type { Level } from "./model";

export type CourseMeta = {
  code: string;
  area: AreaId;
  subarea: string;
  /** Áreas onde o curso também aparece ("Também relacionados"); nunca repete a principal. */
  secondaryAreas?: AreaId[];
  level: Level | null;
};

const LEVEL: Record<string, Level> = { I: "iniciante", M: "intermediario", A: "avancado" };

/** "XF-037:M XF-009" → cursos da subárea (nível após ":"; sem ":" = não avaliado). */
function group(area: AreaId, subarea: string, list: string): CourseMeta[] {
  return list
    .trim()
    .split(/\s+/)
    .map((tok) => {
      const [code, lv] = tok.split(":");
      return { code, area, subarea, level: lv ? LEVEL[lv] : null };
    });
}

const TEC: AreaId = "tecnologia-e-programacao";
const DES: AreaId = "design-e-criatividade";

const ALL: CourseMeta[] = [
  ...group(TEC, "fundamentos-de-programacao", "XF-031B:I XF-037:M XF-038:M XF-039:M XF-063:I"),
  ...group(TEC, "desenvolvimento-web", "XF-005:M XF-006:M XF-024:M XF-035:I XF-061:I XF-062:I XF-064:I XF-065:M XF-068:M XF-074:M"),
  ...group(TEC, "back-end-java", "XF-001:I XF-002:M XF-003:A XF-018:M XF-019:A XF-020:M XF-040:I XF-041:I XF-042:I XF-043:M XF-044:M XF-045:I XF-049:M XF-050:M"),
  ...group(TEC, "python", "XF-056 XF-057 XF-058 XF-059 XF-060"),
  ...group(TEC, "outras-linguagens", "XF-066 XF-067 XF-069 XF-070 XF-071 XF-072 XF-073"),
  ...group(TEC, "banco-de-dados", "XF-007:I XF-008:M XF-025:M XF-046:M XF-047:M XF-048:M XF-051 XF-052:A XF-053:I XF-054:M XF-055:I"),
  ...group(TEC, "devops-e-infraestrutura", "XF-004:M XF-015 XF-026:M XF-027 XF-033:I XF-034 XF-036 XF-076:I XF-077 XF-078"),
  ...group(TEC, "cloud", "XF-122:I XF-123:M XF-124:M"),
  ...group(TEC, "ciberseguranca", "XF-079 XF-108:I XF-109:I XF-110:M XF-111:M XF-112:M XF-113:I XF-114:M XF-115:M XF-116:A XF-117:A XF-118:M XF-119:A XF-120 XF-121"),
  ...group(TEC, "arquitetura-de-software", "XF-021:A XF-022:M XF-023:A XF-075:A"),
  // XF-095 a XF-099: classificados, mas indisponíveis hoje (pastas sem vídeos).
  ...group(TEC, "mobile", "XF-095 XF-096 XF-097 XF-098 XF-099 XF-100 XF-101 XF-102 XF-103 XF-104 XF-105 XF-106 XF-107"),
  ...group(TEC, "ferramentas", "XF-016:M XF-017:I XF-032:I"),
  ...group("inteligencia-artificial", "ia-generativa-e-llms", "XF-009 XF-010 XF-011 XF-012 XF-013 XF-014 XF-028 XF-029 XF-030 XF-031"),
  // XF-089: classificado, mas indisponível hoje. XF-094 fica em UX (conteúdo de validação com usuários).
  ...group(DES, "ux-design", "XF-081:I XF-083:M XF-084:M XF-085:I XF-086:M XF-087:I XF-089 XF-094:M"),
  // XF-093: em UI Design, com o comportamento atual preservado (sem tratamento específico).
  ...group(DES, "ui-design", "XF-082:I XF-088:M XF-090:M XF-091:M XF-092:M XF-093"),
  ...group("negocios-e-financas", "gestao-e-agilidade", "XF-080"),
];

// Única área secundária aprovada.
ALL.find((c) => c.code === "XF-087")!.secondaryAreas = ["negocios-e-financas"];

export const COURSES: readonly CourseMeta[] = ALL;

const BY_CODE = new Map(ALL.map((c) => [c.code, c]));

/** Classificação de um código ("XF-031B"), ou null se o curso ainda não foi classificado. */
export const courseMeta = (code: string | null | undefined): CourseMeta | null => (code ? (BY_CODE.get(code.toUpperCase()) ?? null) : null);

/** Inventário aprovado: XF-001 a XF-124 e o XF-031B (125 cursos). */
export const INVENTORY: readonly string[] = [...Array.from({ length: 124 }, (_, i) => `XF-${String(i + 1).padStart(3, "0")}`), "XF-031B"];
