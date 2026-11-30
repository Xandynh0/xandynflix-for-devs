// Navegação do catálogo contra o backend simulado (catálogo fictício).
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { mockControl } from "../../lib/ipc-mock";

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
const synced = (over: Record<string, unknown> = {}) =>
  mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString(), ...over });

const courseTitles = async () => {
  const list = await screen.findByRole("region", { name: "Cursos" });
  return (await within(list).findAllByRole("link")).map((a) => a.querySelector(".line-clamp-2")?.textContent);
};

describe("catálogo: biblioteca, curso e estrutura do Drive", () => {
  beforeEach(() => synced());

  it("lista cursos em ordem numérica natural, sem a pasta auxiliar", async () => {
    render(<App />);
    await screen.findByText("4 cursos");
    expect(await courseTitles()).toEqual(["Curso Aurora", "Curso Órbita Baixa", "Curso Zênite", "Curso sem numeração"]);
    expect(screen.queryByText(/lista auxiliar/)).not.toBeInTheDocument();
    expect(screen.getByText(/2 módulos · 5 aulas · 45 min/)).toBeInTheDocument();
  });

  it("busca sem acentos/maiúsculas, mostra vazio e limpa", async () => {
    render(<App />);
    await screen.findByText("4 cursos");
    const search = screen.getByRole("searchbox", { name: "Buscar cursos, trilhas e áreas" });
    fireEvent.change(search, { target: { value: "orbita" } });
    expect(await screen.findByText("1 de 4 cursos")).toBeInTheDocument();
    expect(await courseTitles()).toEqual(["Curso Órbita Baixa"]);
    fireEvent.change(search, { target: { value: "ZENITE" } });
    expect(await courseTitles()).toEqual(["Curso Zênite"]);
    fireEvent.change(search, { target: { value: "inexistente" } });
    expect(await screen.findByText("Nenhum curso corresponde a “inexistente”.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(await screen.findByText("4 cursos")).toBeInTheDocument();
  });

  it("ordena por nome e filtra por duração", async () => {
    render(<App />);
    await screen.findByText("4 cursos");
    fireEvent.change(screen.getByRole("combobox", { name: "Ordenar por" }), { target: { value: "nome" } });
    expect(await courseTitles()).toEqual(["Curso Aurora", "Curso Órbita Baixa", "Curso sem numeração", "Curso Zênite"]);
    fireEvent.click(screen.getByRole("button", { name: "Mais de 10 h" }));
    expect(await screen.findByText("Nenhum curso nesta faixa de duração.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mais de 10 h" })).toHaveAttribute("aria-pressed", "true");
  });

  it("abre o curso: módulos e aulas em ordem, expandir/recolher, marcadores e materiais", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("link", { name: /Curso Aurora/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Curso Aurora" })).toBeInTheDocument();
    expect(screen.getByText(/2 módulos · 5 aulas · 45 min · carga declarada 8 h/)).toBeInTheDocument();
    expect(screen.getByText("1 aula sem duração informada pelo Drive")).toBeInTheDocument();

    const [m1, m2] = screen.getAllByRole("button", { expanded: undefined }).filter((b) => b.hasAttribute("aria-expanded"));
    expect(m1).toHaveTextContent("Módulo 1Primeiros raios");
    expect(m2).toHaveTextContent("Módulo 2Céu noturno");
    expect(m1).toHaveAttribute("aria-expanded", "true");
    expect(m2).toHaveAttribute("aria-expanded", "false");

    // ordem 1.2, 1.3, 1.10 (do catálogo, não alfabética)
    const lessons = [...document.querySelectorAll("[data-lesson-id]")].map((li) => li.querySelector(".tabular-nums")?.textContent);
    expect(lessons).toEqual(["1.2", "1.3", "1.10"]);
    expect(screen.getByText("Desafio")).toBeInTheDocument(); // marcador informativo
    const anexos = screen.getByRole("list", { name: "Anexos de Desafio do horizonte" });
    expect(within(anexos).getByText("PDF")).toBeInTheDocument();
    expect(screen.getByText("Resumo do módulo")).toBeInTheDocument();
    expect(screen.queryByText("Projeto prático da constelação")).not.toBeInTheDocument(); // módulo 2 recolhido

    fireEvent.click(m2);
    expect(await screen.findByText("Projeto prático da constelação")).toBeInTheDocument();
    expect(screen.getByText("Projeto")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument(); // aula sem duração: não inventa valor
    fireEvent.click(m1);
    expect(screen.queryByText("Boas-vindas à aurora")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Expandir todos" }));
    expect(screen.getByText("Boas-vindas à aurora")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Recolher todos" }));
    expect(screen.queryByText("Ignição")).not.toBeInTheDocument();

    const mats = screen.getByRole("region", { name: "Materiais do curso" });
    expect(within(mats).getByText("Materiais")).toBeInTheDocument();
    expect(within(mats).getByText("Apostila da aurora")).toBeInTheDocument();
    // sem botão de reprodução falso
    expect(screen.queryByRole("button", { name: /assistir|reproduzir|play/i })).not.toBeInTheDocument();
  });

  it("voltar para a biblioteca preserva a busca", async () => {
    render(<App />);
    await screen.findByText("4 cursos");
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar cursos, trilhas e áreas" }), { target: { value: "aurora" } });
    fireEvent.click(await screen.findByRole("link", { name: /Curso Aurora/ }));
    await screen.findByRole("heading", { level: 1, name: "Curso Aurora" });
    fireEvent.click(screen.getByRole("button", { name: "Voltar à biblioteca" }));
    const search = await screen.findByRole("searchbox", { name: "Buscar cursos, trilhas e áreas" });
    expect(search).toHaveValue("aurora");
    expect(await courseTitles()).toEqual(["Curso Aurora"]);
  });

  it("curso sem módulos mostra as aulas diretamente", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("link", { name: /Curso sem numeração/ }));
    const aulas = await screen.findByRole("region", { name: "Aulas do curso" });
    expect(within(aulas).getByText("Visão panorâmica")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Expandir todos" })).not.toBeInTheDocument();
  });

  it("estrutura original do Drive: nomes originais, navegação por pastas", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("link", { name: "Ver estrutura do Drive" }));
    expect(await screen.findByRole("heading", { name: "Estrutura do Drive" })).toBeInTheDocument();
    expect(await screen.findByText("01 - Curso Aurora (8h)")).toBeInTheDocument();
    expect(screen.getByText("50 lista auxiliar")).toBeInTheDocument(); // diagnóstico mostra tudo
    fireEvent.click(screen.getByText("01 - Curso Aurora (8h)"));
    fireEvent.click(await screen.findByText("Mod 01 - Primeiros raios"));
    const nav = await screen.findByRole("navigation", { name: "Caminho no Drive" });
    expect(within(nav).getByText("Mod 01 - Primeiros raios")).toHaveAttribute("aria-current", "location");
    const names = [...document.querySelectorAll("main li")].map((li) => li.querySelector(".truncate")?.textContent);
    expect(names.slice(0, 3)).toEqual(["1.2 - Boas-vindas à aurora.mp4", "1.3 - Desafio do horizonte.mp4", "1.3 - Desafio do horizonte.pdf"]);
    expect(names.indexOf("1.10 - Fim do módulo fictício.mp4")).toBeGreaterThan(names.indexOf("1.3 - Desafio do horizonte.mp4"));
    fireEvent.click(within(nav).getByText("Backup de cursos"));
    expect(await screen.findByText("10 - Curso Zênite (2h)")).toBeInTheDocument();
  });

  it("estados de erro e de biblioteca vazia", async () => {
    synced({ failCatalog: true });
    const { unmount } = render(<App />);
    expect(await screen.findByText("Falha simulada ao ler o catálogo.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeInTheDocument();
    unmount();
    synced({ emptyCatalog: true });
    render(<App />);
    expect(await screen.findByText(/Nenhum curso na biblioteca ainda/)).toBeInTheDocument();
  });
});
