// Etapa 4.3 — navegação entre catálogo e player (catálogo fictício, <video> simulado).
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { mockControl } from "../../lib/ipc-mock";
import { installFakeMedia, loadMetadata } from "../../test/media";
import { courseViewState } from "../catalog/courseViewState";
import { resetLessonListPref } from "./PlayerPage";

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
const synced = (over: Record<string, unknown> = {}) =>
  mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString(), ...over });

const videoEl = () => document.querySelector("video") as HTMLVideoElement;
const moduleButton = (name: RegExp) =>
  screen.getAllByRole("button").find((b) => b.hasAttribute("aria-expanded") && name.test(b.textContent ?? ""))!;

async function openCourse(courseId: string) {
  window.location.hash = `#/curso/${courseId}`;
  render(<App />);
  await screen.findByRole("heading", { level: 1 });
}

async function playerReady(lessonTitle: RegExp) {
  await screen.findByRole("heading", { level: 1, name: lessonTitle });
  await waitFor(() => expect(videoEl()?.getAttribute("src")).toBeTruthy());
  act(() => loadMetadata(videoEl(), 300));
}

describe("navegação catálogo ↔ player", () => {
  let scrollToSpy: ReturnType<typeof vi.fn>;
  let intoViewSpy: ReturnType<typeof vi.fn>;
  beforeEach(async () => {
    await new Promise((r) => setTimeout(r, 150)); // gravações pendentes do teste anterior
    synced();
    installFakeMedia();
    courseViewState.clear();
    resetLessonListPref();
    scrollToSpy = vi.fn(() => Promise.resolve());
    intoViewSpy = vi.fn();
    Element.prototype.scrollTo = scrollToSpy as unknown as typeof Element.prototype.scrollTo;
    Element.prototype.scrollIntoView = intoViewSpy as unknown as typeof Element.prototype.scrollIntoView;
  });
  afterEach(() => {
    // volta ao comportamento do setup global (Promise, como no Chromium)
    Element.prototype.scrollTo = function () {
      return Promise.resolve() as unknown as void;
    };
  });

  it("cada aula da página do curso tem Assistir e abre a aula certa", async () => {
    await openCourse("c-aurora");
    const links = screen.getAllByRole("link", { name: /^Assistir/ });
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual([
      "Assistir aula 1.2: Boas-vindas à aurora",
      "Assistir aula 1.3: Desafio do horizonte",
      "Assistir aula 1.10: Fim do módulo fictício",
    ]); // só o 1º módulo está aberto
    fireEvent.click(links[1]);
    await playerReady(/Desafio do horizonte/);
    expect(window.location.hash).toBe("#/assistir/c-aurora/v-a13");
    expect(screen.getByText("Aula 2 de 5")).toBeInTheDocument();
  });

  it("curso sem módulos: aulas soltas também têm Assistir; a lista lateral é do curso", async () => {
    await openCourse("c-sem");
    fireEvent.click(screen.getByRole("link", { name: "Assistir Visão panorâmica" }));
    await playerReady(/Visão panorâmica/);
    fireEvent.click(screen.getByRole("button", { name: "Aulas do curso" }));
    const list = screen.getByRole("complementary", { name: "Aulas do curso" });
    expect(within(list).getAllByRole("link")).toHaveLength(1);
  });

  it("lista lateral: aulas do módulo na ordem do catálogo, atual destacada, navegação direta", async () => {
    window.location.hash = "#/assistir/c-aurora/v-a12";
    render(<App />);
    await playerReady(/Boas-vindas à aurora/);
    // janela estreita (jsdom: 1024 px): começa fechada
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Aulas do módulo" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const list = screen.getByRole("complementary", { name: "Aulas do módulo Primeiros raios" });
    const items = within(list).getAllByRole("link");
    expect(items.map((a) => a.querySelector(".tabular-nums")?.textContent)).toEqual(["1.2", "1.3", "1.10"]);
    expect(items[0]).toHaveAttribute("aria-current", "page");
    expect(within(items[0]).getByText("Aula atual")).toBeInTheDocument();
    expect(items.filter((a) => a.hasAttribute("aria-current"))).toHaveLength(1);

    const before = window.history.length;
    fireEvent.click(items[2]);
    await playerReady(/Fim do módulo fictício/);
    expect(window.location.hash).toBe("#/assistir/c-aurora/v-a110");
    const after = within(screen.getByRole("complementary")).getAllByRole("link");
    expect(after[2]).toHaveAttribute("aria-current", "page");
    expect(after[0]).not.toHaveAttribute("aria-current");
    expect(window.history.length).toBe(before); // trocar de aula não empilha histórico
    expect(intoViewSpy).toHaveBeenCalled(); // a atual fica visível na lista

    // próxima aula atravessa para o módulo 2: a lista passa a ser do módulo 2
    fireEvent.click(screen.getAllByRole("button", { name: "Próxima aula" })[0]);
    await playerReady(/Projeto prático da constelação/);
    expect(screen.getByRole("complementary", { name: "Aulas do módulo Céu noturno" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Fechar lista de aulas" }));
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("a lista lateral não reproduz sozinha nem perde as preferências", async () => {
    window.location.hash = "#/assistir/c-aurora/v-a12";
    render(<App />);
    await playerReady(/Boas-vindas à aurora/);
    fireEvent.click(screen.getByRole("button", { name: "Velocidade: 1×" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: /1,5×/ }));
    fireEvent.click(screen.getByRole("button", { name: "Aulas do módulo" }));
    fireEvent.click(within(screen.getByRole("complementary")).getAllByRole("link")[1]);
    await playerReady(/Desafio do horizonte/);
    expect(videoEl().playbackRate).toBe(1.5);
    expect(screen.getByRole("button", { name: "Velocidade: 1,5×" })).toBeInTheDocument();
    // a escolha de lista aberta vale para a sessão
    expect(screen.getByRole("complementary")).toBeInTheDocument();
  });

  it("voltar ao curso preserva módulos abertos e a posição (mesma aula)", async () => {
    await openCourse("c-aurora");
    fireEvent.click(moduleButton(/Céu noturno/)); // abre o módulo 2 (o 1 já está aberto)
    const main = document.querySelector("main")!;
    main.scrollTop = 420;
    fireEvent.click(await screen.findByRole("link", { name: "Assistir aula 2.1: Projeto prático da constelação" }));
    await playerReady(/Projeto prático da constelação/);
    scrollToSpy.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao curso" }));
    await screen.findByRole("heading", { level: 1, name: "Curso Aurora" });
    expect(moduleButton(/Primeiros raios/)).toHaveAttribute("aria-expanded", "true");
    expect(moduleButton(/Céu noturno/)).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(scrollToSpy).toHaveBeenCalledWith({ top: 420 }));
    expect(document.querySelector("[data-returned]")?.getAttribute("data-lesson-id")).toBe("v-a21");
  });

  it("voltar depois de avançar para outro módulo: abre esse módulo e mostra a aula", async () => {
    await openCourse("c-aurora");
    fireEvent.click(screen.getByRole("link", { name: "Assistir aula 1.10: Fim do módulo fictício" }));
    await playerReady(/Fim do módulo fictício/);
    fireEvent.click(screen.getAllByRole("button", { name: "Próxima aula" })[0]); // → módulo 2
    await playerReady(/Projeto prático da constelação/);
    intoViewSpy.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao curso" }));
    await screen.findByRole("heading", { level: 1, name: "Curso Aurora" });
    expect(moduleButton(/Céu noturno/)).toHaveAttribute("aria-expanded", "true");
    expect(moduleButton(/Primeiros raios/)).toHaveAttribute("aria-expanded", "true"); // como estava
    const row = document.querySelector("[data-returned]")!;
    expect(row.getAttribute("data-lesson-id")).toBe("v-a21");
    await waitFor(() => expect(intoViewSpy).toHaveBeenCalled());
    expect(intoViewSpy.mock.contexts.at(-1)).toBe(row);
  });

  it("Esc no player também volta ao curso com o módulo da aula aberto", async () => {
    window.location.hash = "#/assistir/c-aurora/v-a22"; // aberto direto (sem passar pelo curso)
    render(<App />);
    await playerReady(/Observação guiada/);
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    await screen.findByRole("heading", { level: 1, name: "Curso Aurora" });
    expect(moduleButton(/Céu noturno/)).toHaveAttribute("aria-expanded", "true");
    expect(document.querySelector("[data-returned]")?.getAttribute("data-lesson-id")).toBe("v-a22");
  });

  it("abrir o curso normalmente (sem vir do player) não restaura nada e começa do topo", async () => {
    await openCourse("c-aurora");
    expect(moduleButton(/Primeiros raios/)).toHaveAttribute("aria-expanded", "true");
    expect(moduleButton(/Céu noturno/)).toHaveAttribute("aria-expanded", "false");
    expect(document.querySelector("[data-returned]")).toBeNull();
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0 });
  });

  it("curso sem aulas reproduzíveis: aviso, sem Assistir; aula dele não abre", async () => {
    synced({ emptyCourseId: "c-zenite" });
    await openCourse("c-zenite");
    expect(screen.getByText("Este curso não tem aulas disponíveis para assistir.")).toBeInTheDocument();
    expect(screen.queryAllByRole("link", { name: /^Assistir/ })).toHaveLength(0);
    document.body.innerHTML = "";
    window.location.hash = "#/assistir/c-zenite/v-z11";
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Aula não encontrada" })).toBeInTheDocument();
    expect(mockControl.state.playerSourceCalls).toBe(0);
  });

  it("curso inexistente: a página do curso mostra o erro; o player também", async () => {
    window.location.hash = "#/curso/curso-fantasma";
    render(<App />);
    expect(await screen.findByText("Curso não encontrado na biblioteca atual.")).toBeInTheDocument();
    document.body.innerHTML = "";
    window.location.hash = "#/assistir/curso-fantasma/v-a12";
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Aula não encontrada" })).toBeInTheDocument();
  });
});
