// Integridade da organização do conhecimento (Etapa 7): classificação dos 125 cursos, áreas,
// trilhas (sequências congeladas, caminhos alternativos, ordem livre) e disponibilidade.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CourseCard } from "../../lib/ipc";
import { AREAS, areaById, subareaById } from "./areas";
import { COURSES, courseMeta, INVENTORY } from "./courses";
import {
  freeOrderGroups,
  nextUp,
  partOf,
  reqCodes,
  requiredEntries,
  rolesIn,
  stepBlocks,
  stepsDone,
  trailCodes,
  type CourseState,
  type Trail,
} from "./model";
import { TRAILS, trailBySlug } from "./trails";
import { unavailableCodes } from "./useKnowledge";

const t = (slug: string) => trailBySlug(slug)!;
/** Cursos hoje indisponíveis (pastas sem vídeos), conforme a curadoria de 26/11. */
const UNAVAILABLE_TODAY = ["XF-089", "XF-095", "XF-096", "XF-097", "XF-098", "XF-099"];
const states = (done: Iterable<string>) => {
  const s = new Set(done);
  return (c: string): CourseState => (s.has(c) ? "concluido" : "nao_iniciado");
};

describe("classificação dos 125 cursos", () => {
  it("1. todos os códigos do inventário classificados, sem repetição nem código de fora", () => {
    const codes = COURSES.map((c) => c.code);
    expect(codes).toHaveLength(125);
    expect(new Set(codes).size).toBe(125);
    expect(new Set(codes)).toEqual(new Set(INVENTORY));
  });

  it("2 e 3. cada curso tem uma área principal válida e a subárea pertence a ela", () => {
    for (const c of COURSES) {
      const area = areaById(c.area);
      expect(area, c.code).not.toBeNull();
      expect(subareaById(c.subarea)?.area.id, `${c.code} › ${c.subarea}`).toBe(c.area);
    }
  });

  it("4. área secundária nunca repete a principal; só a aprovada (XF-087 → Negócios)", () => {
    const withSecondary = COURSES.filter((c) => c.secondaryAreas?.length);
    expect(withSecondary.map((c) => [c.code, c.secondaryAreas])).toEqual([["XF-087", ["negocios-e-financas"]]]);
    for (const c of withSecondary) expect(c.secondaryAreas).not.toContain(c.area);
  });

  it("distribuição aprovada por subárea (119 visíveis + 6 indisponíveis)", () => {
    const count = (sub: string) => COURSES.filter((c) => c.subarea === sub).length;
    expect(
      Object.fromEntries(AREAS.flatMap((a) => a.subareas.map((s) => [s.id, count(s.id)]))),
    ).toEqual({
      "fundamentos-de-programacao": 5,
      "desenvolvimento-web": 10,
      "back-end-java": 14,
      python: 5,
      "outras-linguagens": 7,
      "banco-de-dados": 11,
      "devops-e-infraestrutura": 10,
      cloud: 3,
      ciberseguranca: 15,
      "arquitetura-de-software": 4,
      mobile: 13, // 8 disponíveis + XF-095 a XF-099
      ferramentas: 3,
      "ia-generativa-e-llms": 10,
      "ux-design": 8, // 7 disponíveis + XF-089
      "ui-design": 6,
      "gestao-e-agilidade": 1,
    });
    expect(courseMeta("XF-094")?.subarea).toBe("ux-design");
    expect(courseMeta("XF-093")?.subarea).toBe("ui-design");
    expect(courseMeta("xf-031b")?.subarea).toBe("fundamentos-de-programacao");
  });

  it("nível: 77 visíveis avaliados; os demais (e os 6 indisponíveis) ficam sem nível", () => {
    const visible = COURSES.filter((c) => !UNAVAILABLE_TODAY.includes(c.code));
    expect(visible).toHaveLength(119);
    expect(visible.filter((c) => c.level).length).toBe(77);
    for (const code of UNAVAILABLE_TODAY) expect(courseMeta(code)?.level).toBeNull();
    for (const code of ["XF-093", "XF-120", "XF-121", "XF-079", "XF-106", "XF-107", "XF-009"]) expect(courseMeta(code)?.level, code).toBeNull();
    expect(courseMeta("XF-116")?.level).toBe("avancado");
  });

  it("8 áreas fixas; as 4 sem cursos não têm subáreas", () => {
    expect(AREAS.map((a) => a.id)).toHaveLength(8);
    const empty = AREAS.filter((a) => !COURSES.some((c) => c.area === a.id)).map((a) => a.id);
    expect(empty).toEqual(["ciencia-e-matematica", "idiomas-e-comunicacao", "engenharia-e-industria", "humanidades"]);
    for (const id of empty) expect(areaById(id)!.subareas).toEqual([]);
  });
});

describe("disponibilidade (separada da classificação)", () => {
  const card = (number: string | null, ordinal = 1) =>
    ({ driveId: `d${number}-${ordinal}`, number, ordinal, title: "x", position: 1, collection: null, declaredHours: null, modules: 0, lessons: 1, materials: 0, durationMs: 0, lessonsWithoutDuration: 0 }) as CourseCard;

  it("números de pastas sem vídeos viram códigos; número repetido de um visível fica não identificado", () => {
    const un = unavailableCodes([{ number: "89" }, { number: "95" }, { number: "50" }, { number: "abc" }], [card("50"), card("1")]);
    expect([...un]).toEqual(["XF-089", "XF-095"]);
  });

  it("8. nenhum curso indisponível é obrigatório em trilha alguma", () => {
    for (const tr of TRAILS) for (const e of requiredEntries(tr)) expect(UNAVAILABLE_TODAY, `${tr.slug}: ${e.code}`).not.toContain(e.code);
  });
});

describe("trilhas", () => {
  it("só códigos do inventário (inclusive nos requisitos)", () => {
    const inv = new Set(INVENTORY);
    for (const tr of TRAILS) {
      for (const code of trailCodes(tr)) expect(inv.has(code), code).toBe(true);
      for (const e of [...requiredEntries(tr), ...tr.complements]) for (const c of reqCodes(e)) expect(inv.has(c), `${tr.slug}: ${c}`).toBe(true);
    }
  });

  it("nível pertence ao curso: nenhuma trilha define nível próprio", () => {
    for (const tr of TRAILS) for (const e of [...requiredEntries(tr), ...tr.complements]) expect("level" in e, `${tr.slug}: ${e.code}`).toBe(false);
  });

  it("6 e 7. nenhum requisito técnico ou precedência aparece depois do curso; sem ciclos", () => {
    for (const tr of TRAILS) {
      // ordem linear: etapa, depois posição no caminho
      const pos = new Map<string, number>();
      tr.steps.forEach((s, i) => s.paths.forEach((p) => p.courses.forEach((c, k) => pos.set(c.code, i * 100 + k))));
      const edges = new Map<string, string[]>();
      for (const e of requiredEntries(tr)) {
        const deps = [...(e.technical ?? []), ...(e.precedence ?? [])].flatMap((r) => ("anyOf" in r ? r.anyOf : [])).filter((c) => pos.has(c));
        edges.set(e.code, deps);
        for (const r of [...(e.technical ?? []), ...(e.precedence ?? [])]) {
          if (!("anyOf" in r)) continue;
          const inTrail = r.anyOf.filter((c) => pos.has(c));
          if (inTrail.length) expect(inTrail.some((c) => pos.get(c)! < pos.get(e.code)!), `${tr.slug}: ${e.code} depende de ${r.anyOf.join("/")}`).toBe(true);
        }
      }
      // ciclo: busca em profundidade
      const seen = new Map<string, 1 | 2>();
      const visit = (n: string): void => {
        expect(seen.get(n), `${tr.slug}: ciclo em ${n}`).not.toBe(1);
        if (seen.get(n) === 2) return;
        seen.set(n, 1);
        (edges.get(n) ?? []).forEach(visit);
        seen.set(n, 2);
      };
      [...edges.keys()].forEach(visit);
    }
  });

  it("9. cada caminho alternativo, sozinho, conclui a sua etapa", () => {
    for (const tr of TRAILS) {
      tr.steps.forEach((s, i) => {
        if (s.paths.length < 2) return;
        for (const p of s.paths) {
          const st = states(p.courses.map((c) => c.code));
          expect(stepsDone({ ...tr, steps: [tr.steps[i]] }, st), `${tr.slug} ${p.label}`).toBe(1);
        }
      });
    }
    // Pentest: base + caminho A (7 cursos) ou base + caminho B (5 cursos) concluem a trilha
    const pt = t("pentest-e-seguranca-ofensiva");
    const base = ["XF-108", "XF-109", "XF-110", "XF-112"];
    expect(stepsDone(pt, states([...base, "XF-113", "XF-114", "XF-118"]))).toBe(5);
    expect(stepsDone(pt, states([...base, "XF-116"]))).toBe(5);
    expect(stepsDone(pt, states([...base, "XF-113", "XF-114"]))).toBe(4); // caminho A incompleto
  });

  it("10. ordem livre: grupos contíguos, ≥ 2 etapas, um caminho cada, sem dependência interna e mesmo resultado em qualquer ordem", () => {
    const found: Record<string, string[][]> = {};
    for (const tr of TRAILS) {
      for (const [g, idx] of freeOrderGroups(tr)) {
        expect(idx.length, g).toBeGreaterThanOrEqual(2);
        idx.forEach((v, k) => k > 0 && expect(v, `${g} contíguo`).toBe(idx[k - 1] + 1));
        const codes = idx.flatMap((i) => {
          expect(tr.steps[i].paths, `${g}: um caminho por etapa`).toHaveLength(1);
          return tr.steps[i].paths[0].courses.map((c) => c.code);
        });
        for (const i of idx) {
          for (const e of tr.steps[i].paths[0].courses) {
            const deps = [...(e.technical ?? []), ...(e.precedence ?? [])].flatMap((r) => ("anyOf" in r ? r.anyOf : []));
            expect(deps.filter((d) => codes.includes(d) && d !== e.code), `${e.code} sem dependência dentro do grupo`).toEqual([]);
          }
        }
        // qualquer ordem: concluir só o 2º conta 1 etapa, igual a concluir só o 1º
        const before = tr.steps.slice(0, idx[0]).flatMap((s) => s.paths[0].courses.map((c) => c.code));
        const counts = codes.map((c) => stepsDone(tr, states([...before, c])));
        expect(new Set(counts).size, g).toBe(1);
        expect(stepsDone(tr, states([...before, ...codes]))).toBe(stepsDone(tr, states([...before, ...[...codes].reverse()])));
        // o próximo curso sugerido oferece as etapas pendentes do grupo, sem preferência
        expect(nextUp(tr, states(before))!.codes).toEqual(codes);
        (found[tr.slug] ??= []).push(codes);
      }
    }
    expect(found).toEqual({ "pentest-e-seguranca-ofensiva": [["XF-109", "XF-110"]], "seguranca-em-nuvem": [["XF-123", "XF-124"]] });
    expect(stepBlocks(t("pentest-e-seguranca-ofensiva")).map((b) => b.steps)).toEqual([[0], [1, 2], [3], [4]]);
  });

  it("12. curso compartilhado: um só registro, papéis por trilha", () => {
    expect(partOf(TRAILS, "XF-108").map((r) => [r.trail.slug, r.role, r.step])).toEqual([
      ["seguranca-de-aplicacoes", "obrigatorio", 0],
      ["pentest-e-seguranca-ofensiva", "obrigatorio", 0],
      ["seguranca-em-nuvem", "complementar", undefined],
    ]);
    expect(partOf(TRAILS, "XF-117").map((r) => [r.trail.slug, r.role])).toEqual([
      ["desenvolvimento-front-end", "complementar"],
      ["banco-de-dados", "complementar"],
      ["seguranca-de-aplicacoes", "obrigatorio"],
      ["pentest-e-seguranca-ofensiva", "complementar"],
    ]);
    expect(rolesIn(t("pentest-e-seguranca-ofensiva"), "XF-116").map((r) => r.role)).toEqual(["alternativa"]);
    expect(partOf(TRAILS, "XF-093")).toEqual([]); // XF-093: nenhum tratamento específico
  });

  it("13. as 9 trilhas conferem com a curadoria (sequências, contagens e complementares)", () => {
    const seq = (tr: Trail) => tr.steps.map((s) => s.paths.map((p) => p.courses.map((c) => c.code).join(">")).join(" | "));
    expect(seq(t("seguranca-de-aplicacoes"))).toEqual(["XF-108", "XF-115", "XF-111", "XF-117", "XF-119"]);
    expect(seq(t("pentest-e-seguranca-ofensiva"))).toEqual(["XF-108", "XF-109", "XF-110", "XF-112", "XF-113>XF-114>XF-118 | XF-116"]);
    expect(seq(t("seguranca-em-nuvem"))).toEqual(["XF-122", "XF-123", "XF-124"]);
    expect(seq(t("ux-design"))).toEqual(["XF-081", "XF-087", "XF-084", "XF-085", "XF-083", "XF-086", "XF-094"]);
    expect(seq(t("ui-design-e-figma"))).toEqual(["XF-082", "XF-091", "XF-088", "XF-090", "XF-092"]);
    expect(TRAILS.map((x) => [x.slug, x.complements.length])).toEqual([
      ["fundamentos-de-programacao", 2],
      ["desenvolvimento-front-end", 10],
      ["back-end-java-e-apis", 16],
      ["banco-de-dados", 8],
      ["seguranca-de-aplicacoes", 8],
      ["pentest-e-seguranca-ofensiva", 10],
      ["seguranca-em-nuvem", 7],
      ["ux-design", 3],
      ["ui-design-e-figma", 3],
    ]);
    expect(t("pentest-e-seguranca-ofensiva").complements.map((c) => c.code)).toContain("XF-120");
    expect(t("seguranca-em-nuvem").complements.map((c) => c.code)).not.toContain("XF-034");
    // conhecimento exigido (não um curso): Figma básico, atendido pelo XF-082
    const ui = t("ui-design-e-figma");
    for (const code of ["XF-088", "XF-090", "XF-092"]) {
      const e = requiredEntries(ui).find((x) => x.code === code)!;
      expect(e.knowledge).toEqual([{ knowledge: "Figma básico", satisfiedBy: ["XF-082"] }]);
      expect(e.technical).toBeUndefined();
    }
    expect(trailBySlug("ux-design")!.area).toBe("design-e-criatividade");
  });

  it("próximo curso: caminho já iniciado; sem início, 'escolha um caminho'", () => {
    const pt = t("pentest-e-seguranca-ofensiva");
    const base = ["XF-108", "XF-109", "XF-110", "XF-112"];
    expect(nextUp(pt, states(base))).toEqual({ step: 4, codes: ["XF-113", "XF-116"], choose: true });
    const st = (c: string): CourseState => (base.includes(c) ? "concluido" : c === "XF-116" ? "em_andamento" : "nao_iniciado");
    expect(nextUp(pt, st)).toEqual({ step: 4, codes: ["XF-116"], choose: false });
    expect(nextUp(pt, states([...base, "XF-116"]))).toBeNull();
  });
});

/**
 * Repositório público: nenhum título real de curso nos arquivos versionados de dados.
 * A lista de títulos vem do inventário local (`private/`, fora do git); sem ele o teste não tem
 * com o que comparar e só confere que o inventário não está dentro de `src/`.
 */
describe("varredura de títulos", () => {
  const inventory = join(process.cwd(), "private", "curadoria", "2026-11-26_inventario-125-cursos.json");
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|md|json)$/.test(f) ? [p] : [];
    });

  it.runIf(existsSync(inventory))("nenhum título de curso nos dados de conhecimento, trilhas e capas", () => {
    const titles: string[] = JSON.parse(readFileSync(inventory, "utf8"))
      .cursos.map((c: { titulo: string }) => fold(c.titulo).trim())
      .filter((s: string) => s.length >= 20); // títulos curtos/genéricos ("PostgreSQL") não identificam um curso
    expect(titles.length).toBeGreaterThan(100);
    const scanned = [...files(join(process.cwd(), "src", "features", "knowledge")), ...files(join(process.cwd(), "src", "covers")), join(process.cwd(), "docs", "covers.md")];
    for (const f of scanned) {
      const text = fold(readFileSync(f, "utf8"));
      for (const title of titles) expect(text.includes(title), `${f} contém um título de curso`).toBe(false);
    }
  });

  it("o inventário privado não está dentro de src/", () => {
    expect(files(join(process.cwd(), "src")).some((f) => /inventario/i.test(f))).toBe(false);
  });
});
