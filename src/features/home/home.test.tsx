// Página inicial (Etapa 5.5): hero do curso em destaque, painel "Sua biblioteca", barra superior.
// Contra o backend simulado (catálogo fictício de 4 cursos).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import type { CourseCard, CourseDetail, LessonView, ModuleView } from "../../lib/ipc";
import { mockControl } from "../../lib/ipc-mock";
import { firstLesson, pickFeatured } from "./featured";

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
const synced = (over: Record<string, unknown> = {}) =>
  mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString(), ...over });

const card = (over: Partial<CourseCard>): CourseCard => ({
  driveId: "x",
  title: "X",
  number: null,
  position: 1,
  collection: null,
  declaredHours: null,
  modules: 0,
  lessons: 1,
  materials: 0,
  durationMs: 0,
  lessonsWithoutDuration: 0,
  ordinal: 1,
  ...over,
});
const lesson = (driveId: string): LessonView => ({ driveId, title: driveId, number: null, position: 1, durationMs: null, tags: [], attachments: [] });
const mod = (over: Partial<ModuleView>): ModuleView =>
  ({ driveId: "m", title: "M", number: null, position: 1, lessons: [], materials: [], groups: [], modules: [], lessonCount: 0, durationMs: 0, ...over }) as ModuleView;

describe("curso em destaque (regra)", () => {
  it("é sempre o primeiro na ordem numérica que tem aulas", () => {
    const cs = [
      card({ driveId: "c10", number: "10" }),
      card({ driveId: "c02", number: "02" }),
      card({ driveId: "c01", number: "01", lessons: 0 }), // sem aulas: pulado
      card({ driveId: "sem", number: null }),
    ];
    expect(pickFeatured(cs)?.driveId).toBe("c02");
    expect(pickFeatured([card({ lessons: 0 })])).toBeNull();
    expect(pickFeatured([])).toBeNull();
  });

  it("primeira aula: aulas soltas do curso; senão, primeiro módulo com aula (em profundidade)", () => {
    const base = { course: card({}), materials: [], groups: [] } as unknown as CourseDetail;
    expect(firstLesson({ ...base, lessons: [lesson("solta")], modules: [mod({ lessons: [lesson("m1")] })] })?.driveId).toBe("solta");
    expect(firstLesson({ ...base, lessons: [], modules: [mod({ lessons: [], modules: [mod({ lessons: [lesson("sub")] })] }), mod({ lessons: [lesson("m2")] })] })?.driveId).toBe("sub");
    expect(firstLesson({ ...base, lessons: [], modules: [] })).toBeNull();
  });
});

describe("página inicial", () => {
  beforeEach(() => synced());

  it("hero mostra o curso 1 com dados reais, sem progresso inventado", async () => {
    render(<App />);
    const hero = await screen.findByRole("region", { name: "Curso em destaque" });
    expect(within(hero).getByRole("heading", { level: 2, name: "Curso Aurora" })).toBeInTheDocument();
    expect(within(hero).getByText("Curso 1", { exact: false })).toBeInTheDocument();
    expect(within(hero).getByText("2 módulos")).toBeInTheDocument();
    expect(within(hero).getByText("carga declarada 8 h")).toBeInTheDocument();
    expect(await within(hero).findByText("Primeiros raios")).toBeInTheDocument(); // primeiro módulo real
    // Nada de histórico/progresso enquanto não existir (Etapa 6).
    expect(hero.textContent).not.toMatch(/%|continuar|conclu|horas estudadas|assistid/i);
    expect(hero.querySelector("[data-hero-image]")).not.toBeNull(); // imagem ou bloco neutro (imagem fora do git)
  });

  it("“Começar curso” abre a primeira aula no player; “Ver curso” abre a página do curso", async () => {
    render(<App />);
    const hero = await screen.findByRole("region", { name: "Curso em destaque" });
    const startBtn = await within(hero).findByRole("button", { name: "Começar curso" });
    await waitFor(() => expect(startBtn).toBeEnabled());
    fireEvent.click(startBtn);
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/assistir\/c-aurora\//));
    expect(await screen.findByRole("heading", { level: 1, name: "Boas-vindas à aurora" }, { timeout: 4000 })).toBeInTheDocument();

    window.location.hash = "#/";
    const hero2 = await screen.findByRole("region", { name: "Curso em destaque" });
    fireEvent.click(within(hero2).getByRole("button", { name: "Ver curso" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Curso Aurora" })).toBeInTheDocument();
  });

  it("busca na barra superior: recolhe o hero, filtra a grade e volta ao limpar", async () => {
    render(<App />);
    await screen.findByRole("region", { name: "Curso em destaque" });
    const search = screen.getByRole("searchbox", { name: "Buscar cursos, trilhas e áreas" });
    fireEvent.change(search, { target: { value: "zenite" } });
    expect(await screen.findByText("1 de 4 cursos")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Curso em destaque" })).not.toBeInTheDocument();
    expect(window.location.hash).toContain("q=zenite");
    fireEvent.change(search, { target: { value: "" } });
    expect(await screen.findByRole("region", { name: "Curso em destaque" })).toBeInTheDocument();
    expect(screen.getByText("4 cursos")).toBeInTheDocument();
  });

  it("sincronização: estado e ação só na barra superior — um único botão", async () => {
    render(<App />);
    await screen.findByText("4 cursos");
    expect(screen.getAllByRole("button", { name: "Sincronizar agora" })).toHaveLength(1);
    expect(screen.getAllByText(/Última sincronização/)).toHaveLength(1);
  });

  it("painel “Sua biblioteca”: h1, métricas reais e atalhos", async () => {
    render(<App />);
    await screen.findByText("4 cursos");
    const panel = screen.getByRole("region", { name: "Backup de cursos" });
    expect(within(panel).getByRole("heading", { level: 1, name: "Backup de cursos" })).toBeInTheDocument();
    expect(within(panel).getByText("Cursos").nextElementSibling).toHaveTextContent("4");
    const shortcuts = within(panel).getByRole("navigation", { name: "Atalhos da biblioteca" });
    expect(within(shortcuts).getByRole("link", { name: "Ver estrutura do Drive" })).toHaveAttribute("href", "#/estrutura");
    expect(await within(shortcuts).findByRole("link", { name: /Revisão\s*6 pendentes/ })).toHaveAttribute("href", "#/revisao");
    fireEvent.click(within(shortcuts).getByRole("button", { name: "Trocar pasta" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("sem cursos com aulas: sem hero, a página continua funcionando", async () => {
    synced({ emptyCatalog: true });
    render(<App />);
    expect(await screen.findByText("0 cursos")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Curso em destaque" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Backup de cursos" })).toBeInTheDocument();
  });
});
