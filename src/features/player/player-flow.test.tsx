// Player (Etapa 4.2) contra o backend simulado (catálogo fictício) e um <video> simulado.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { mockControl } from "../../lib/ipc-mock";
import { emit, fail, finish, installFakeMedia, loadMetadata, mediaLog, mediaOptions } from "../../test/media";
import { recoveryConfig } from "./VideoPlayer";

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
const synced = (over: Record<string, unknown> = {}) =>
  mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString(), ...over });

const videoEl = () => document.querySelector("video") as HTMLVideoElement;

async function open(course: string, lesson: string, duration = 600) {
  window.location.hash = `#/assistir/${course}/${lesson}`;
  render(<App />);
  await screen.findByRole("region", { name: "Player" });
  await waitFor(() => expect(videoEl().getAttribute("src")).toContain(`/v/${lesson}`));
  act(() => loadMetadata(videoEl(), duration));
  return videoEl();
}

const key = (k: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }));
  });

describe("player: tela, reprodução e navegação", () => {
  beforeEach(async () => {
    // gravações de preferências pendentes do teste anterior terminam antes do novo estado
    await new Promise((r) => setTimeout(r, 150));
    synced();
    installFakeMedia();
  });

  it("abre a aula certa em tela própria, sem barra lateral, e começa a tocar", async () => {
    const v = await open("c-aurora", "v-a13");
    expect(screen.queryByRole("navigation", { name: "Principal" })).not.toBeInTheDocument();
    const crumbs = screen.getByRole("navigation", { name: "Localização da aula" });
    expect(crumbs).toHaveTextContent("Curso Aurora›Primeiros raios›Desafio do horizonte");
    expect(within(crumbs).getByText("Desafio do horizonte")).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("Aula 2 de 5")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Desafio do horizonte");
    expect(screen.getByText("Primeiros raios · Curso Aurora · 12 min")).toBeInTheDocument();
    expect(v.hasAttribute("controls")).toBe(false); // sem controles nativos duplicados
    expect(v.getAttribute("src")).toMatch(/^http:\/\/127\.0\.0\.1:/);
    expect(mediaLog).toContain("play");
    expect(screen.getByRole("button", { name: "Pausar" })).toBeInTheDocument();
  });

  it("estado de carregamento aparece com atraso e some ao tocar", async () => {
    const v = await open("c-aurora", "v-a12");
    act(() => emit(v, "waiting"));
    expect(screen.queryByText("Carregando…")).not.toBeInTheDocument(); // não pisca
    expect(await screen.findByText("Carregando…")).toBeInTheDocument();
    act(() => emit(v, "playing"));
    await waitFor(() => expect(screen.queryByText("Carregando…")).not.toBeInTheDocument());
  });

  it("controles: reproduzir/pausar, ±10 s, busca na linha do tempo e tempo", async () => {
    const v = await open("c-aurora", "v-a12");
    fireEvent.click(screen.getByRole("button", { name: "Pausar" }));
    expect(v.paused).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Reproduzir" }));
    expect(v.paused).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Avançar 10 segundos" }));
    expect(v.currentTime).toBe(10);
    fireEvent.click(screen.getByRole("button", { name: "Voltar 10 segundos" }));
    expect(v.currentTime).toBe(0);
    const timeline = screen.getByRole("slider", { name: "Posição do vídeo" });
    fireEvent.keyDown(timeline, { key: "End" });
    expect(v.currentTime).toBe(600);
    fireEvent.keyDown(timeline, { key: "Home" });
    fireEvent.keyDown(timeline, { key: "ArrowRight" });
    expect(v.currentTime).toBe(5);
    expect(timeline).toHaveAttribute("aria-valuetext", "0:05 de 10:00");
    expect(screen.getByLabelText("Tempo")).toHaveTextContent("0:05 / 10:00");
  });

  it("volume, mudo e velocidade mudam o vídeo e são gravados em player_prefs", async () => {
    const v = await open("c-aurora", "v-a12");
    fireEvent.click(screen.getByRole("button", { name: "Desativar som" }));
    expect(v.muted).toBe(true);
    expect(screen.getByRole("button", { name: "Ativar som" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Ativar som" }));
    expect(v.muted).toBe(false);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Volume" }), { key: "ArrowLeft" });
    expect(v.volume).toBe(0.95);
    fireEvent.click(screen.getByRole("button", { name: "Velocidade: 1×" }));
    const menu = screen.getByRole("menu", { name: "Velocidade de reprodução" });
    fireEvent.click(within(menu).getByRole("menuitemradio", { name: /1,5×/ }));
    expect(v.playbackRate).toBe(1.5);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await waitFor(() => expect(mockControl.state.playerPrefs).toEqual({ volume: 0.95, muted: false, rate: 1.5 }));
    expect(mockControl.state.playerPrefsWrites).toBe(1); // alterações seguidas viram uma gravação
  });

  it("recupera preferências gravadas e ignora valores inválidos", async () => {
    synced({ playerPrefs: { volume: 0.3, muted: true, rate: 1.25 } });
    let v = await open("c-aurora", "v-a12");
    await waitFor(() => expect(v.playbackRate).toBe(1.25));
    expect([v.volume, v.muted]).toEqual([0.3, true]);
    expect(screen.getByRole("button", { name: "Velocidade: 1,25×" })).toBeInTheDocument();
    document.body.innerHTML = "";

    synced({ playerPrefs: { volume: 7, muted: "sim", rate: 3 } });
    installFakeMedia();
    v = await open("c-aurora", "v-a12");
    await waitFor(() => expect(screen.getByRole("button", { name: "Velocidade: 1×" })).toBeInTheDocument());
    expect([v.volume, v.muted, v.playbackRate]).toEqual([1, false, 1]);
  });

  it("atalhos de teclado, sem interferir ao digitar em campos", async () => {
    const v = await open("c-aurora", "v-a12");
    key(" ");
    expect(v.paused).toBe(true);
    key("k");
    expect(v.paused).toBe(false);
    key("ArrowRight");
    expect(v.currentTime).toBe(5);
    key("l");
    expect(v.currentTime).toBe(15);
    key("j");
    expect(v.currentTime).toBe(5);
    key("ArrowLeft");
    expect(v.currentTime).toBe(0);
    key("ArrowDown");
    expect(v.volume).toBe(0.95);
    key("m");
    expect(v.muted).toBe(true);
    key("f");
    expect(screen.getByRole("button", { name: "Sair da tela cheia" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("navigation", { name: "Localização da aula" })).not.toBeInTheDocument();
    key("Escape");
    expect(screen.getByRole("button", { name: "Tela cheia" })).toBeInTheDocument();

    // campo de texto em foco: teclas são do usuário
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    key(" ", {}, input);
    key("m", {}, input);
    expect([v.paused, v.muted]).toEqual([false, true]);
    input.remove();
    // atalhos com Ctrl são do sistema
    key("k", { ctrlKey: true });
    expect(v.paused).toBe(false);

    key("N", { shiftKey: true });
    expect(await screen.findByRole("heading", { level: 1, name: /Desafio do horizonte/ })).toBeInTheDocument();
    key("Escape");
    expect(await screen.findByRole("heading", { level: 1, name: "Curso Aurora" })).toBeInTheDocument();
  });

  it("fim da aula: mostra Próxima aula sem avançar sozinho; Voltar ao curso", async () => {
    const v = await open("c-aurora", "v-a13");
    act(() => finish(v));
    const end = await screen.findByRole("dialog", { name: "Fim da aula" });
    expect(within(end).getByText("1.10 · Fim do módulo fictício")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 400));
    expect(window.location.hash).toBe("#/assistir/c-aurora/v-a13"); // nada de reprodução automática
    fireEvent.click(within(end).getByRole("button", { name: "Próxima aula" }));
    expect(await screen.findByRole("heading", { level: 1, name: /Fim do módulo fictício/ })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/assistir/c-aurora/v-a110");
    // atravessa o módulo pelos controles
    fireEvent.click(screen.getAllByRole("button", { name: "Próxima aula" })[0]);
    expect(await screen.findByText("Aula 4 de 5")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Localização da aula" })).toHaveTextContent("Céu noturno");
    fireEvent.click(screen.getAllByRole("button", { name: "Aula anterior" })[0]);
    expect(await screen.findByText("Aula 3 de 5")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao curso" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Curso Aurora" })).toBeInTheDocument();
  });

  it("última aula: Fim do curso, sem próxima", async () => {
    const v = await open("c-aurora", "v-a22");
    for (const b of screen.getAllByRole("button", { name: "Próxima aula" })) expect(b).toBeDisabled();
    act(() => finish(v));
    const end = await screen.findByRole("dialog", { name: "Fim do curso" });
    expect(within(end).getByText("Fim do curso")).toBeInTheDocument();
    expect(within(end).queryByRole("button", { name: "Próxima aula" })).not.toBeInTheDocument();
    fireEvent.click(within(end).getByRole("button", { name: "Voltar ao curso" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Curso Aurora" })).toBeInTheDocument();
  });

  it("lista materiais da aula, do módulo e do curso, sem ações", async () => {
    await open("c-aurora", "v-a13");
    const mats = screen.getByRole("region", { name: "Materiais" });
    expect(within(mats).getByRole("heading", { name: "Materiais da aula" })).toBeInTheDocument();
    expect(within(mats).getByText("Desafio do horizonte")).toBeInTheDocument();
    expect(within(mats).getByText("Resumo do módulo")).toBeInTheDocument();
    expect(within(mats).getByText("Apostila da aurora")).toBeInTheDocument();
    expect(within(mats).queryAllByRole("link")).toHaveLength(0);
    expect(within(mats).queryAllByRole("button")).toHaveLength(0);
  });

  it("aula sem materiais próprios mostra só os do curso; curso sem materiais não mostra a seção", async () => {
    await open("c-aurora", "v-a21");
    const mats = screen.getByRole("region", { name: "Materiais" });
    expect(within(mats).queryByRole("heading", { name: "Materiais da aula" })).not.toBeInTheDocument();
    expect(within(mats).getByRole("heading", { name: "Materiais do curso" })).toBeInTheDocument();
    document.body.innerHTML = "";
    installFakeMedia();
    await open("c-sem", "v-s1");
    expect(screen.queryByRole("region", { name: "Materiais" })).not.toBeInTheDocument();
    expect(screen.getByText("Aula 1 de 1")).toBeInTheDocument();
  });

  it("aula ou curso inexistentes", async () => {
    window.location.hash = "#/assistir/c-aurora/nao-existe";
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Aula não encontrada" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Player" })).not.toBeInTheDocument();
    expect(mockControl.state.playerSourceCalls).toBe(0); // nada é aberto
    document.body.innerHTML = "";
    window.location.hash = "#/assistir/curso-fantasma/v-a12";
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Aula não encontrada" })).toBeInTheDocument();
    document.body.innerHTML = "";
    window.location.hash = "#/assistir/c-orbita/v-a12"; // aula de outro curso
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Aula não encontrada" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ir para a biblioteca" }));
    expect(await screen.findByText("4 cursos")).toBeInTheDocument();
  });

  it("erro recuperável oferece nova tentativa; definitivo não", async () => {
    // 4.4: antes do alerta há 3 tentativas automáticas (esperas encurtadas no teste)
    const saved = { ...recoveryConfig, delaysMs: [...recoveryConfig.delaysMs] };
    Object.assign(recoveryConfig, { delaysMs: [5, 5, 5] });
    synced({ playerSourceError: { code: "network", message: "Não foi possível falar com o Google Drive. Verifique a conexão." } });
    window.location.hash = "#/assistir/c-aurora/v-a12";
    render(<App />);
    const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
    Object.assign(recoveryConfig, saved);
    expect(mockControl.state.playerSourceCalls).toBe(4); // 1 abertura + 3 tentativas
    expect(alert).toHaveTextContent("Não foi possível falar com o Google Drive");
    mockControl.state.playerSourceError = null;
    fireEvent.click(within(alert).getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(videoEl().getAttribute("src")).toContain("/v/v-a12"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mockControl.state.playerSourceCalls).toBe(5);
  });

  it("erro definitivo: sem nova tentativa; autorização leva às configurações", async () => {
    const v = await open("c-aurora", "v-a12");
    mockControl.state.playerDiagnosis = { code: "auth", retry: "never", message: "Sua autorização do Google expirou ou foi revogada. Conecte novamente." };
    act(() => fail(v, 2));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Sua autorização do Google expirou");
    expect(within(alert).queryByRole("button", { name: "Tentar novamente" })).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Abrir configurações" }));
    expect(await screen.findByRole("heading", { name: "Configurações" })).toBeInTheDocument();
  });

  it("formato não suportado sem diagnóstico do proxy: definitivo", async () => {
    const v = await open("c-aurora", "v-a12");
    act(() => fail(v, 4));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Este arquivo não pode ser reproduzido.");
    expect(within(alert).queryByRole("button", { name: "Tentar novamente" })).not.toBeInTheDocument();
  });

  it("reprodução automática recusada mostra o botão de reproduzir", async () => {
    mediaOptions.rejectPlay = true;
    await open("c-aurora", "v-a12");
    const big = await screen.findAllByRole("button", { name: "Reproduzir" });
    expect(big.length).toBeGreaterThanOrEqual(2); // central + barra
    mediaOptions.rejectPlay = false;
    fireEvent.click(big[0]);
    expect(videoEl().paused).toBe(false);
  });

  it("aviso de versão diferente da sincronizada e de modo só cache", async () => {
    synced({ playerChangedSinceSync: true, playerCacheOnly: true });
    await open("c-aurora", "v-a12");
    expect(await screen.findByText(/mudou no Google Drive desde a última sincronização/)).toBeInTheDocument();
    expect(screen.getByText(/Apenas trechos já carregados nesta máquina/)).toBeInTheDocument();
  });

  it("ao sair do player o vídeo é liberado (sem streams pendentes)", async () => {
    await open("c-aurora", "v-a12");
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao curso" }));
    await screen.findByRole("heading", { level: 1, name: "Curso Aurora" });
    expect(mediaLog).toContain("unload");
    expect(document.querySelector("video")).toBeNull();
  });
});
