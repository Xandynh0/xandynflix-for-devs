// Página do curso (Etapa 5.6): cabeçalho, “Começar curso”, voltar, aula que voltou do player,
// erro com nova tentativa e ausência de dados de progresso. Backend simulado (catálogo fictício).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { mockControl } from "../../lib/ipc-mock";
import { installFakeMedia } from "../../test/media";
import { expectDecorativeCover } from "../../test/cover-check";

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
const synced = (over: Record<string, unknown> = {}) =>
  mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString(), ...over });

async function openCourse(courseId: string) {
  window.location.hash = `#/curso/${courseId}`;
  render(<App />);
  return screen.findByRole("heading", { level: 1 });
}

describe("página do curso", () => {
  beforeEach(() => {
    synced();
    installFakeMedia();
  });

  it("cabeçalho: rótulo com o número, título h1 completo, informações reais e capa decorativa", async () => {
    const h1 = await openCourse("c-aurora");
    expect(h1).toHaveTextContent("Curso Aurora");
    const header = h1.closest("header")!;
    expect(within(header).getByText("XF-001")).toHaveClass("text-accent"); // "Curso XF-001"
    // Etapa 7: localização Área › Subárea (links), nível avaliado e "Faz parte de"
    const loc = within(header).getByRole("navigation", { name: "Localização do curso" });
    expect(within(loc).getByRole("link", { name: "Tecnologia e Programação" })).toHaveAttribute("href", "#/areas/tecnologia-e-programacao");
    expect(within(loc).getByRole("link", { name: "Back-End Java" })).toBeInTheDocument();
    expect(within(header).getByText("Iniciante")).toBeInTheDocument();
    const part = screen.getByRole("heading", { name: "Faz parte de" }).closest("section")!;
    expect(within(part).getByRole("link", { name: /Back-End Java e APIs/ })).toHaveTextContent("Obrigatório · etapa 2");
    expect(within(header).getByText("2 módulos · 5 aulas · 45 min · carga declarada 8 h")).toBeInTheDocument();
    // Título nunca é cortado (títulos longos quebram linha).
    expect(h1.className).not.toMatch(/truncate|line-clamp/);
    expectDecorativeCover(header.querySelector("[data-course-cover]"), "capa do cabeçalho");
  });

  it("“Começar curso” abre a primeira aula real no player", async () => {
    await openCourse("c-aurora");
    fireEvent.click(screen.getByRole("button", { name: "Começar curso" }));
    await waitFor(() => expect(window.location.hash).toBe("#/assistir/c-aurora/v-a12"));
    expect(await screen.findByRole("heading", { level: 1, name: "Boas-vindas à aurora" }, { timeout: 4000 })).toBeInTheDocument();
  });

  it("curso sem aulas: sem “Começar curso” e com o aviso", async () => {
    synced({ emptyCourseId: "c-aurora" });
    await openCourse("c-aurora");
    expect(screen.queryByRole("button", { name: "Começar curso" })).not.toBeInTheDocument();
    expect(screen.getByText("Este curso não tem aulas disponíveis para assistir.")).toBeInTheDocument();
  });

  it("“Voltar à biblioteca”: botão com nome acessível claro; sem vir da biblioteca, vai para o início", async () => {
    await openCourse("c-orbita");
    const back = screen.getByRole("button", { name: "Voltar à biblioteca" });
    expect(back.querySelector("svg")).not.toBeNull(); // ícone de seta (decorativo)
    fireEvent.click(back);
    expect(await screen.findByRole("region", { name: "Cursos" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/");
  });

  it("aula que voltou do player: só a barra amarela (sem texto), demais aulas sem marca", async () => {
    await openCourse("c-aurora");
    fireEvent.click(screen.getByRole("link", { name: "Assistir aula 1.3: Desafio do horizonte" }));
    await screen.findByRole("heading", { level: 1, name: /^Desafio do horizonte/ }, { timeout: 4000 }); // o h1 do player inclui o marcador
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao curso" }));
    await screen.findByRole("heading", { level: 1, name: "Curso Aurora" });
    const marked = [...document.querySelectorAll<HTMLElement>("[data-returned]")];
    expect(marked.map((li) => li.dataset.lessonId)).toEqual(["v-a13"]);
    expect(marked[0]).toHaveClass("shadow-bar-start");
    expect(marked[0].textContent).not.toMatch(/aberta|última|recente|voc[eê] parou/i);
    const others = [...document.querySelectorAll<HTMLElement>("[data-lesson-id]")].filter((li) => li !== marked[0]);
    expect(others.some((li) => li.classList.contains("shadow-bar-start"))).toBe(false);
  });

  it("erro ao abrir: mensagem e “Tentar novamente” que repete a consulta", async () => {
    synced({ failCatalog: true });
    window.location.hash = "#/curso/c-aurora";
    render(<App />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Falha simulada ao ler o catálogo.");
    mockControl.state.failCatalog = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Curso Aurora" })).toBeInTheDocument();
  });

  it("sem dados de progresso ou histórico em nenhum ponto da página", async () => {
    await openCourse("c-aurora");
    fireEvent.click(screen.getByRole("button", { name: "Expandir todos" }));
    const page = document.querySelector("main")!.textContent ?? "";
    expect(page).not.toMatch(/%|conclu|assistid|continuar|retomar|última aula|favorit/i);
  });
});
