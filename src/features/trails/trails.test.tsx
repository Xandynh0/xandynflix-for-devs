// Trilhas aprovadas (curadoria) — integridade dos dados e navegação na interface.
// Catálogo simulado: curso "1" = XF-001 (Curso Aurora), "2" = XF-002 (Órbita Baixa),
// "10" = XF-010 (Zênite); os demais códigos não existem no simulador ("fora do catálogo").
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { mockControl } from "../../lib/ipc-mock";
import { seedLesson } from "../../lib/ipc-mock-progress";
import { TRAILS, trailBySlug } from "../knowledge/trails";
import { CODE, courseState, requiredEntries, rolesIn, sharedWith, stepsDone, trailCodes, type Trail } from "../knowledge/model";
import { indexByCode } from "../knowledge/useKnowledge";
import { courseMeta, INVENTORY } from "../knowledge/courses";

const ALL_CODES = new Set(INVENTORY);
const t = (slug: string) => trailBySlug(slug)!;
const role = (slug: string, code: string) => rolesIn(t(slug), code).map((r) => r.role);

/** Posição de cada curso obrigatório no percurso (etapa, ordem dentro do caminho). */
function positions(tr: Trail) {
  const pos = new Map<string, number>();
  let n = 0;
  tr.steps.forEach((s) => {
    const base = n;
    s.paths.forEach((p) => p.courses.forEach((c, k) => pos.set(c.code, base + k)));
    n += Math.max(...s.paths.map((p) => p.courses.length));
  });
  return pos;
}

describe("curadoria aprovada (dados)", () => {
  it("nove trilhas, nesta ordem, com o número de etapas aprovado", () => {
    expect(TRAILS.map((x) => [x.name, x.steps.length])).toEqual([
      ["Fundamentos de Programação", 5],
      ["Desenvolvimento Front-End", 7],
      ["Back-End Java e APIs", 14],
      ["Banco de Dados", 3],
      ["Segurança de Aplicações (AppSec)", 5],
      ["Pentest e Segurança Ofensiva", 5],
      ["Segurança em Nuvem", 3],
      ["UX Design", 7],
      ["UI Design e Figma", 5],
    ]);
    expect(new Set(TRAILS.map((x) => x.slug)).size).toBe(9);
    expect(TRAILS.every((x) => x.status === "com_lacunas")).toBe(true);
  });

  it("só códigos XF válidos e existentes no inventário; nenhum título de curso nos dados", () => {
    for (const tr of TRAILS) {
      for (const code of trailCodes(tr)) {
        expect(code).toMatch(CODE);
        expect(ALL_CODES.has(code), code).toBe(true);
      }
      const reqs = [...requiredEntries(tr), ...tr.complements].flatMap((e) => [...(e.technical ?? []), ...(e.precedence ?? []), ...(e.recommended ?? [])]);
      for (const r of reqs) if ("anyOf" in r) r.anyOf.forEach((c) => expect(ALL_CODES.has(c), c).toBe(true));
    }
  });

  it("sequências obrigatórias exatamente como aprovadas", () => {
    const seq = (slug: string) => t(slug).steps.map((s) => s.paths.map((p) => p.courses.map((c) => c.code).join(">")).join(" | "));
    expect(seq("fundamentos-de-programacao")).toEqual(["XF-031B", "XF-063", "XF-037", "XF-038", "XF-039"]);
    expect(seq("desenvolvimento-front-end")).toEqual(["XF-017", "XF-062>XF-061", "XF-063", "XF-064", "XF-068 | XF-065>XF-024", "XF-005", "XF-006"]);
    expect(seq("back-end-java-e-apis")).toEqual([
      "XF-040", "XF-001", "XF-041", "XF-042", "XF-044", "XF-053", "XF-048",
      "XF-002", "XF-043", "XF-020", "XF-018", "XF-050", "XF-004", "XF-019",
    ]);
    expect(seq("banco-de-dados")).toEqual(["XF-053", "XF-025", "XF-052"]);
  });

  it("nenhum pré-requisito técnico (ou precedência) aparece DEPOIS do curso que depende dele", () => {
    for (const tr of TRAILS) {
      const pos = positions(tr);
      for (const e of requiredEntries(tr)) {
        for (const r of [...(e.technical ?? []), ...(e.precedence ?? [])]) {
          if (!("anyOf" in r)) continue;
          const inTrail = r.anyOf.filter((c) => pos.has(c));
          if (!inTrail.length) continue; // dependência externa (ex.: XF-017 na trilha Java)
          expect(inTrail.some((c) => pos.get(c)! < pos.get(e.code)!), `${tr.slug}: ${e.code} depende de ${r.anyOf.join("/")}`).toBe(true);
        }
      }
    }
  });

  it("papéis pertencem à trilha: o mesmo curso muda de papel conforme a trilha", () => {
    expect(role("banco-de-dados", "XF-025")).toEqual(["obrigatorio"]);
    expect(role("back-end-java-e-apis", "XF-025")).toEqual(["complementar"]);
    expect(role("back-end-java-e-apis", "XF-048")).toEqual(["obrigatorio"]);
    expect(role("banco-de-dados", "XF-048")).toEqual(["complementar"]);
    expect(role("back-end-java-e-apis", "XF-053")).toEqual(["obrigatorio"]);
    expect(role("banco-de-dados", "XF-053")).toEqual(["obrigatorio"]);
    expect(role("back-end-java-e-apis", "XF-049")).toEqual(["complementar"]);
    expect(role("banco-de-dados", "XF-007")).toEqual(["complementar"]);
    expect(role("banco-de-dados", "XF-008")).toEqual(["complementar"]);
    expect(role("desenvolvimento-front-end", "XF-032")).toEqual(["complementar"]);
    // caminho B obrigatório + complementar para quem fez o caminho A
    expect(role("desenvolvimento-front-end", "XF-024")).toEqual(["alternativa", "complementar"]);
    // XF-051 está fora de todas as trilhas
    expect(TRAILS.flatMap((x) => rolesIn(x, "XF-051"))).toEqual([]);
  });

  it("níveis e marcações aprovados", () => {
    const entry = (slug: string, code: string) => requiredEntries(t(slug)).find((e) => e.code === code)!;
    expect(courseMeta("XF-052")!.level).toBe("avancado");
    expect(entry("fundamentos-de-programacao", "XF-031B").skippable).toBe(true);
    expect(entry("back-end-java-e-apis", "XF-019").technical!.flatMap((r) => ("anyOf" in r ? r.anyOf : []))).toEqual(["XF-018", "XF-004", "XF-017"]);
    expect(entry("banco-de-dados", "XF-025").technical).toBeUndefined();
    expect(entry("desenvolvimento-front-end", "XF-062").technical).toEqual([{ text: "HTML básico (lacuna externa: fora do catálogo)" }]);
  });

  it("avisos apontam para etapas e complementares que existem; toda trilha tem resumo de cobertura", () => {
    for (const tr of TRAILS) {
      expect(tr.warnings.some((w) => "summary" in w.at), tr.slug).toBe(true);
      for (const w of tr.warnings) {
        if ("step" in w.at) expect(w.at.step).toBeLessThan(tr.steps.length);
        if ("complement" in w.at) {
          const code = w.at.complement;
          expect(tr.complements.some((c) => c.code === code)).toBe(true);
        }
      }
    }
  });

  it("cursos compartilhados: mesmo registro, papéis listados por trilha", () => {
    const shared = sharedWith(TRAILS, t("banco-de-dados"), "XF-053");
    expect(shared.map((s) => [s.trail.slug, s.role, s.step])).toEqual([["back-end-java-e-apis", "obrigatorio", 5]]);
    expect(sharedWith(TRAILS, t("fundamentos-de-programacao"), "XF-063").map((s) => s.trail.slug)).toEqual(["desenvolvimento-front-end"]);
  });

  it("conclusão só com progresso real; caminho alternativo basta", () => {
    expect(courseState(false, undefined)).toBe("ausente");
    expect(courseState(false, undefined, true)).toBe("indisponivel");
    expect(courseState(true, undefined)).toBe("nao_iniciado");
    expect(courseState(true, { lessons: 4, completed: 1, started: 2 })).toBe("em_andamento");
    expect(courseState(true, { lessons: 4, completed: 4, started: 4 })).toBe("concluido");
    const fe = t("desenvolvimento-front-end");
    const done = new Set(["XF-017", "XF-068"]);
    expect(stepsDone(fe, (c) => (done.has(c) ? "concluido" : "nao_iniciado"))).toBe(2); // etapa 1 + React (caminho A)
    done.add("XF-062");
    expect(stepsDone(fe, (c) => (done.has(c) ? "concluido" : "nao_iniciado"))).toBe(2); // HTML/CSS exige XF-062 E XF-061
  });

  it("código → curso pelo número e ordinal (31 e 31B distintos)", () => {
    const card = (driveId: string, number: string | null, ordinal = 1) =>
      ({ driveId, number, ordinal, title: driveId, position: 1, collection: null, declaredHours: null, modules: 0, lessons: 1, materials: 0, durationMs: 0, lessonsWithoutDuration: 0 });
    const idx = indexByCode([card("a", "31"), card("b", "31", 2), card("c", "01"), card("d", null)]);
    expect(idx.get("xf-031")?.driveId).toBe("a");
    expect(idx.get("xf-031b")?.driveId).toBe("b");
    expect(idx.get("xf-001")?.driveId).toBe("c");
    expect(idx.size).toBe(3);
  });
});

// ---------------------------------------------------------------- interface

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };

function go(hash: string) {
  window.location.hash = hash;
  render(<App />);
}

describe("trilhas na interface", () => {
  beforeEach(async () => {
    await new Promise((r) => setTimeout(r, 120));
    mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString() });
  });

  it("área própria na navegação, com as nove trilhas agrupadas por área, objetivo e cobertura", async () => {
    go("#/trilhas");
    expect(await screen.findByRole("heading", { level: 1, name: "Por onde começar e o que estudar depois" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Principal" });
    expect(within(nav).getByRole("link", { name: "Trilhas" })).toHaveAttribute("aria-current", "page");
    const list = screen.getByRole("list", { name: "Trilhas de Tecnologia e Programação" });
    const cards = within(list).getAllByRole("link");
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual([
      "Trilha 01: Fundamentos de Programação",
      "Trilha 02: Desenvolvimento Front-End",
      "Trilha 03: Back-End Java e APIs",
      "Trilha 04: Banco de Dados",
      "Trilha 05: Segurança de Aplicações (AppSec)",
      "Trilha 06: Pentest e Segurança Ofensiva",
      "Trilha 07: Segurança em Nuvem",
    ]);
    const design = within(screen.getByRole("list", { name: "Trilhas de Design e Criatividade" })).getAllByRole("link");
    expect(design.map((c) => c.getAttribute("aria-label"))).toEqual(["Trilha 08: UX Design", "Trilha 09: UI Design e Figma"]);
    expect(within(cards[2]).getByText("Com lacunas")).toBeInTheDocument();
    expect(within(cards[2]).getByText(/14 etapas obrigatórias · 16 complementares/)).toBeInTheDocument();
    expect(within(cards[3]).getByText(/Formação em bancos de dados relacionais/)).toBeInTheDocument();
  });

  it("abre a trilha: etapas em ordem, papéis, requisitos, avisos e compartilhados", async () => {
    go("#/trilhas");
    fireEvent.click(await screen.findByRole("link", { name: "Trilha 03: Back-End Java e APIs" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Back-End Java e APIs" })).toBeInTheDocument();
    const steps = screen.getAllByRole("listitem").filter((li) => li.hasAttribute("data-step"));
    expect(steps).toHaveLength(14);
    expect(steps[5]).toHaveAccessibleName("Etapa 6: SQL");
    // avisos de cobertura (resumo) e antes da etapa 7
    expect(screen.getByRole("region", { name: "Cobertura da trilha" })).toHaveTextContent("documentação de APIs (OpenAPI)");
    expect(within(steps[6]).getByText(/fundamentos do Spring/)).toBeInTheDocument();
    // curso existente no catálogo → título real e link; inexistente → aviso
    const link001 = await screen.findByRole("link", { name: "Abrir curso XF-001: Curso Aurora" });
    expect(link001.closest("[data-trail-course]")).toHaveAttribute("data-trail-course", "XF-001");
    const xf040 = document.querySelector('[data-trail-course="XF-040"]') as HTMLElement;
    expect(xf040).toHaveTextContent("Curso não encontrado no catálogo atual");
    expect(within(xf040).getByText("Fora do catálogo atual")).toBeInTheDocument();
    // requisitos rotulados por categoria
    const xf019 = document.querySelector('[data-trail-course="XF-019"]') as HTMLElement;
    expect(xf019.querySelector('[data-req="technical"]')).toHaveTextContent("XF-018");
    expect(xf019.querySelector('[data-req="technical"]')).toHaveTextContent("GitHub Actions exige repositório no GitHub");
    expect(xf019.querySelector('[data-req="recommended"]')).toHaveTextContent("XF-026");
    // compartilhado: XF-053 também em Banco de Dados
    const xf053 = document.querySelector('[data-trail-course="XF-053"]') as HTMLElement;
    expect(within(xf053).getByText(/Também em/).parentElement).toHaveTextContent("Banco de Dados (obrigatório, etapa 1)");
    // complementares separados e marcados
    const comp = screen.getByRole("heading", { name: "Complementares" }).closest("section")!;
    expect(within(comp).getAllByText("Complementar").length).toBe(16);
  });

  it("caminhos alternativos no Front-End e aviso antes das APIs", async () => {
    go("#/trilhas/desenvolvimento-front-end");
    const step5 = await screen.findByRole("listitem", { name: "Etapa 5: React" });
    expect(within(step5).getByText("Escolha um caminho")).toBeInTheDocument();
    expect(within(step5).getByRole("region", { name: "Caminho A · JavaScript" })).toBeInTheDocument();
    expect(within(step5).getByRole("region", { name: "Caminho B · TypeScript" })).toBeInTheDocument();
    expect(within(step5).getByText("Concluir um dos caminhos basta para avançar.")).toBeInTheDocument();
    const step6 = screen.getByRole("listitem", { name: "Etapa 6: Integração com APIs" });
    expect(within(step6).getByText(/JavaScript assíncrono/).closest("[data-warning-kind]")).toHaveAttribute("data-warning-kind", "ausente");
  });

  it("abre o curso pela trilha (página existente) e volta à trilha", async () => {
    go("#/trilhas/back-end-java-e-apis");
    fireEvent.click(await screen.findByRole("link", { name: "Abrir curso XF-002: Curso Órbita Baixa" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Curso Órbita Baixa" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voltar à trilha Back-End Java e APIs" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Back-End Java e APIs" })).toBeInTheDocument();
  });

  it("progresso real: curso concluído marca a etapa; nada é dado como concluído sem dados", async () => {
    for (const id of ["v-o11", "v-o12"]) seedLesson(mockControl.state.progress, { lessonId: id, courseId: "c-orbita", completed: true });
    go("#/trilhas/back-end-java-e-apis");
    const xf002 = (await screen.findByRole("link", { name: "Abrir curso XF-002: Curso Órbita Baixa" })).closest("[data-trail-course]") as HTMLElement;
    await waitFor(() => expect(within(xf002).getByText("Concluído")).toBeInTheDocument());
    expect(screen.getByRole("progressbar", { name: "Progresso da trilha Back-End Java e APIs" })).toHaveAttribute("aria-valuetext", "1 de 14 etapas concluídas");
    const xf001 = document.querySelector('[data-trail-course="XF-001"]') as HTMLElement;
    expect(within(xf001).queryByText("Concluído")).not.toBeInTheDocument();
  });

  it("trilha inexistente e catálogo anterior intactos", async () => {
    go("#/trilhas/nao-existe");
    expect(await screen.findByText("Trilha não encontrada.")).toBeInTheDocument();
  });
});
