// Etapa 4.4 — recuperação automática, modo sem conexão (trechos em cache) e eventos de reprodução.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import type { CachedRanges, PlayerDiagnosis } from "../../lib/ipc";
import { mockControl } from "../../lib/ipc-mock";
import { emit, fail, finish, installFakeMedia, loadMetadata, setTime } from "../../test/media";
import { onPlaybackEvent, type PlaybackEvent } from "./playbackEvents";
import { recoveryConfig } from "./VideoPlayer";

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
const synced = (over: Record<string, unknown> = {}) =>
  mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString(), ...over });

const NET: PlayerDiagnosis = { code: "network", retry: "auto", message: "Não foi possível falar com o Google Drive. Verifique a conexão." };
const BUSY: PlayerDiagnosis = { code: "upstream_busy", retry: "auto", message: "O Google Drive está ocupado no momento. Tente de novo em instantes." };
const AUTH: PlayerDiagnosis = { code: "auth", retry: "never", message: "Sua autorização do Google expirou ou foi revogada. Conecte novamente." };
const CHANGED: PlayerDiagnosis = { code: "changed", retry: "reopen", message: "Este vídeo mudou no Google Drive desde que foi aberto." };
const OFFLINE: PlayerDiagnosis = { code: "offline_uncached", retry: "when_online", message: "Sem conexão. Apenas trechos já carregados nesta máquina podem ser reproduzidos." };

const videoEl = () => document.querySelector("video") as HTMLVideoElement;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const calls = () => mockControl.state.playerSourceCalls;

/** 1/4 do arquivo no cache (bytes reais) → 0–150 s de 600 s. */
const quarter: CachedRanges = { sizeBytes: 1000, durationMs: 600_000, ranges: [{ startByte: 0, endByte: 249, startMs: 0, endMs: 150_000 }] };

let events: PlaybackEvent[] = [];
let off: () => void = () => {};
const saved = { ...recoveryConfig, delaysMs: [...recoveryConfig.delaysMs] };

async function open(lesson = "v-a12", duration = 600) {
  window.location.hash = `#/assistir/c-aurora/${lesson}`;
  render(<App />);
  await screen.findByRole("region", { name: "Player" });
  await waitFor(() => expect(videoEl().getAttribute("src")).toContain(`/v/${lesson}`));
  act(() => loadMetadata(videoEl(), duration));
  return videoEl();
}

/** Espera a próxima abertura (tentativa) chegar ao elemento e carrega os metadados. */
async function nextOpening(n: number, duration = 600) {
  await waitFor(() => expect(calls()).toBe(n), { timeout: 2000 });
  await waitFor(() => expect(videoEl().getAttribute("src")).toBeTruthy());
  await act(async () => {
    await sleep(80); // a abertura simulada leva 60 ms
  });
  act(() => loadMetadata(videoEl(), duration));
}

describe("recuperação, cache sem conexão e eventos", () => {
  beforeEach(async () => {
    await sleep(150);
    synced();
    installFakeMedia();
    // verificação de travamento só nos testes de travamento (evita contagens dependentes de tempo)
    Object.assign(recoveryConfig, { delaysMs: [20, 20, 20], stableMs: 300, stallCheckMs: 600_000 });
    events = [];
    off = onPlaybackEvent((e) => events.push(e));
  });
  afterEach(() => {
    off();
    Object.assign(recoveryConfig, saved);
  });

  it("falha de rede: tenta de novo sozinho e retoma no mesmo ponto", async () => {
    const v = await open();
    act(() => setTime(v, 120));
    mockControl.state.playerDiagnoses = [NET];
    act(() => fail(v, 2));
    expect(await screen.findByText("Conexão interrompida. Reconectando…")).toBeInTheDocument();
    expect(screen.getByText("Tentativa 1 de 3")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await nextOpening(2);
    expect(videoEl().currentTime).toBe(120);
    await waitFor(() => expect(screen.queryByText(/Reconectando/)).not.toBeInTheDocument());
    const err = events.find((e) => e.type === "error")!;
    expect(err).toMatchObject({ code: "network", recoverable: true, attempt: 1, positionS: 120 });
    expect(events.some((e) => e.type === "recovered")).toBe(true);
  });

  it("travamento sem evento de erro (WebView2): falha registrada no proxy inicia a recuperação", async () => {
    recoveryConfig.stallCheckMs = 100;
    const v = await open();
    act(() => setTime(v, 75));
    mockControl.state.playerDiagnoses = [NET];
    act(() => emit(v, "waiting")); // o Chromium fica esperando, sem "error"
    expect(await screen.findByText("Tentativa 1 de 3")).toBeInTheDocument();
    await nextOpening(2);
    expect(videoEl().currentTime).toBe(75);
  });

  it("sob StrictMode (como no app em desenvolvimento) a recuperação também funciona", async () => {
    recoveryConfig.stallCheckMs = 100;
    window.location.hash = "#/assistir/c-aurora/v-a12";
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    await waitFor(() => expect(videoEl()?.getAttribute("src")).toContain("/v/v-a12"));
    act(() => loadMetadata(videoEl(), 600));
    act(() => setTime(videoEl(), 33));
    mockControl.state.playerDiagnoses = [NET];
    act(() => emit(videoEl(), "waiting"));
    expect(await screen.findByText("Tentativa 1 de 3")).toBeInTheDocument();
    await nextOpening(2);
    expect(videoEl().currentTime).toBe(33);
  });

  it("travamento só por lentidão (nenhuma falha registrada): continua esperando, sem tentativas", async () => {
    recoveryConfig.stallCheckMs = 100;
    const v = await open();
    act(() => emit(v, "waiting"));
    await sleep(450); // várias verificações
    expect(mockControl.state.playerDiagnoseCalls).toBeGreaterThanOrEqual(2);
    expect(calls()).toBe(1);
    expect(screen.queryByText(/Tentativa/)).not.toBeInTheDocument();
    expect(screen.getByText("Carregando…")).toBeInTheDocument();
  });

  it("Drive ocupado tem mensagem própria", async () => {
    const v = await open();
    mockControl.state.playerDiagnoses = [BUSY];
    act(() => fail(v, 2));
    expect(await screen.findByText("O Google Drive está ocupado. Tentando de novo…")).toBeInTheDocument();
  });

  it("no máximo 3 tentativas; depois, alerta com tentativa manual e nenhum laço", async () => {
    const v0 = await open();
    act(() => setTime(v0, 42));
    mockControl.state.playerDiagnosis = NET; // falha sempre
    act(() => fail(videoEl(), 2));
    for (let n = 2; n <= 4; n++) {
      await nextOpening(n);
      act(() => fail(videoEl(), 2));
    }
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Não foi possível falar com o Google Drive");
    await sleep(200);
    expect(calls()).toBe(4); // 1 abertura + 3 tentativas, e parou
    const errs = events.filter((e) => e.type === "error");
    expect(errs.map((e) => (e as { attempt: number }).attempt)).toEqual([1, 2, 3, 3]);
    // manual: orçamento renovado e retomada no mesmo ponto
    mockControl.state.playerDiagnosis = null;
    fireEvent.click(within(alert).getByRole("button", { name: "Tentar novamente" }));
    await nextOpening(5);
    expect(videoEl().currentTime).toBe(42);
  });

  it("erro definitivo não gera tentativa", async () => {
    const v = await open();
    mockControl.state.playerDiagnoses = [AUTH];
    act(() => fail(v, 2));
    await screen.findByRole("alert");
    await sleep(150);
    expect(calls()).toBe(1);
    expect(events.find((e) => e.type === "error")).toMatchObject({ code: "auth", recoverable: false });
  });

  it("arquivo mudou: reabre uma vez; se repetir, para", async () => {
    const v = await open();
    mockControl.state.playerDiagnosis = CHANGED;
    act(() => fail(v, 2));
    expect(await screen.findByText("O vídeo mudou no Google Drive. Reabrindo…")).toBeInTheDocument();
    await nextOpening(2);
    act(() => fail(videoEl(), 2));
    expect(await screen.findByRole("alert")).toHaveTextContent("Este vídeo mudou no Google Drive");
    await sleep(150);
    expect(calls()).toBe(2);
  });

  it("uma recuperação por vez: falhas repetidas não disparam tentativas paralelas", async () => {
    const v = await open();
    mockControl.state.playerDiagnoses = [NET, NET, NET];
    act(() => {
      fail(v, 2);
      fail(v, 2);
      fail(v, 2);
    });
    await nextOpening(2);
    await sleep(150);
    expect(calls()).toBe(2);
    expect(mockControl.state.playerDiagnoseCalls).toBe(1);
    expect(events.filter((e) => e.type === "error")).toHaveLength(1);
  });

  it("30 s de reprodução estável renovam o orçamento", async () => {
    await open();
    mockControl.state.playerDiagnosis = NET;
    // 3 falhas, cada uma recuperada (orçamento esgotado)
    for (let n = 2; n <= 4; n++) {
      act(() => fail(videoEl(), 2));
      await nextOpening(n);
      act(() => emit(videoEl(), "playing"));
    }
    // tocando de forma estável por mais que o limite (300 ms no teste)
    await sleep(350);
    act(() => setTime(videoEl(), 200));
    act(() => fail(videoEl(), 2));
    expect(await screen.findByText("Tentativa 1 de 3")).toBeInTheDocument(); // não é alerta
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("sem conexão: barra mostra só os trechos reais do cache e a fração disponível", async () => {
    synced({ offline: true, playerCachedRanges: quarter });
    await open();
    expect(await screen.findByLabelText("Disponível sem conexão")).toHaveTextContent("Sem conexão: 25% disponível");
    expect(screen.getByLabelText("Disponível sem conexão")).not.toHaveTextContent(/inteira/);
    const marks = document.querySelectorAll("[data-testid=cached-marks] [data-mark]");
    expect(marks).toHaveLength(1);
    expect((marks[0] as HTMLElement).style.left).toBe("0%");
    expect((marks[0] as HTMLElement).style.width).toBe("25%");
  });

  it("sem conexão: aula inteira ou nada em cache são descritos com exatidão", async () => {
    synced({ offline: true, playerCachedRanges: { sizeBytes: 1000, durationMs: 600_000, ranges: [{ startByte: 0, endByte: 999, startMs: 0, endMs: 600_000 }] } });
    await open();
    expect(await screen.findByLabelText("Disponível sem conexão")).toHaveTextContent("Aula inteira disponível sem conexão");
    document.body.innerHTML = "";
    synced({ offline: true, playerCachedRanges: { sizeBytes: 1000, durationMs: 600_000, ranges: [] } });
    installFakeMedia();
    await open();
    expect(await screen.findByLabelText("Disponível sem conexão")).toHaveTextContent("Nada desta aula disponível sem conexão");
  });

  it("online não mostra marcação de cache", async () => {
    synced({ playerCachedRanges: quarter });
    await open();
    await sleep(150);
    expect(screen.queryByLabelText("Disponível sem conexão")).not.toBeInTheDocument();
    expect(document.querySelector("[data-testid=cached-marks]")).toBeNull();
  });

  it("sem conexão: buscar fora do cache avisa na hora; uma única verificação de conexão", async () => {
    synced({ offline: true, playerCachedRanges: quarter, reconnectRestores: false });
    const v = await open();
    await screen.findByLabelText("Disponível sem conexão");
    act(() => setTime(v, 30));
    const t0 = Date.now();
    fireEvent.keyDown(screen.getByRole("slider", { name: "Posição do vídeo" }), { key: "End" });
    expect(await screen.findByText("Este trecho ainda não foi carregado e não está disponível sem conexão.")).toBeInTheDocument();
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(v.currentTime).toBe(30);
    await sleep(150);
    expect(calls()).toBe(1); // continua sem conexão: nada é reaberto
    expect(mockControl.state.reconnectCalls).toBe(1); // uma verificação, sem repetição
    // dentro do cache: busca normal
    fireEvent.keyDown(screen.getByRole("slider", { name: "Posição do vídeo" }), { key: "Home" });
    expect(v.currentTime).toBe(0);
  });

  it("trecho fora do cache durante a reprodução: sem tentativas cegas; escolher trecho em cache retoma", async () => {
    synced({ offline: true, playerCachedRanges: quarter });
    const v = await open();
    await screen.findByLabelText("Disponível sem conexão");
    act(() => setTime(v, 149));
    mockControl.state.playerDiagnoses = [OFFLINE];
    act(() => fail(v, 2));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Apenas trechos já carregados");
    expect(alert).toHaveTextContent("Escolha na barra um trecho marcado como disponível");
    await sleep(150);
    expect(calls()).toBe(1); // nenhuma tentativa automática
    const slider = screen.getByRole("slider", { name: "Posição do vídeo" });
    expect(slider).not.toHaveAttribute("aria-disabled");
    fireEvent.keyDown(slider, { key: "Home" }); // 0 s, dentro do cache
    await nextOpening(2);
    expect(videoEl().currentTime).toBe(0);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("conexão de volta percebida ao pedir um trecho não baixado: retoma no ponto pedido", async () => {
    synced({ offline: true, playerCachedRanges: quarter }); // a reconexão encontra a rede
    const v = await open();
    await screen.findByLabelText("Disponível sem conexão");
    act(() => setTime(v, 30));
    fireEvent.keyDown(screen.getByRole("slider", { name: "Posição do vídeo" }), { key: "End" });
    await nextOpening(2);
    expect(mockControl.state.reconnectCalls).toBe(1);
    expect(videoEl().currentTime).toBe(600);
    await waitFor(() => expect(screen.queryByLabelText("Disponível sem conexão")).not.toBeInTheDocument());
  });

  it("conexão de volta: reconecta e retoma do mesmo ponto", async () => {
    synced({ offline: true, playerCachedRanges: quarter });
    const v = await open();
    await screen.findByLabelText("Disponível sem conexão");
    act(() => setTime(v, 149));
    mockControl.state.playerDiagnoses = [OFFLINE];
    act(() => fail(v, 2));
    await screen.findByRole("alert");
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await nextOpening(2);
    expect(mockControl.state.reconnectCalls).toBe(1);
    expect(videoEl().currentTime).toBe(149);
    await waitFor(() => expect(screen.queryByLabelText("Disponível sem conexão")).not.toBeInTheDocument()); // online de novo
  });

  it("eventos: início, pausa, retomada, avanço/retrocesso, fim, saída e troca de aula", async () => {
    const v = await open("v-a12");
    fireEvent.click(screen.getByRole("button", { name: "Pausar" }));
    fireEvent.click(screen.getByRole("button", { name: "Reproduzir" }));
    fireEvent.click(screen.getByRole("button", { name: "Avançar 10 segundos" }));
    fireEvent.click(screen.getByRole("button", { name: "Voltar 10 segundos" }));
    act(() => finish(v));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Fim da aula" })).getByRole("button", { name: "Próxima aula" }));
    await screen.findByRole("heading", { level: 1, name: /Desafio do horizonte/ });
    await waitFor(() => expect(videoEl().getAttribute("src")).toContain("/v/v-a13"));
    act(() => loadMetadata(videoEl(), 300));
    await waitFor(() => expect(events.some((e) => e.type === "started" && e.lessonId === "v-a13")).toBe(true));
    const seq = events.map((e) => e.type);
    expect(seq).toEqual(["started", "paused", "resumed", "seeked", "seeked", "ended", "closed", "lesson_changed", "started"]);
    const [fwd, back] = events.filter((e) => e.type === "seeked") as Extract<PlaybackEvent, { type: "seeked" }>[];
    expect([fwd.direction, fwd.fromS, fwd.positionS]).toEqual(["forward", 0, 10]);
    expect([back.direction, back.fromS, back.positionS]).toEqual(["backward", 10, 0]);
    expect(events.find((e) => e.type === "lesson_changed")).toMatchObject({ courseId: "c-aurora", fromLessonId: "v-a12", toLessonId: "v-a13" });
    expect(events[0]).toMatchObject({ type: "started", courseId: "c-aurora", lessonId: "v-a12", durationS: 600 });
  });

  it("eventos não carregam URLs, chaves, títulos, mensagens nem campos fora do contrato", async () => {
    const v = await open();
    mockControl.state.playerDiagnoses = [NET];
    act(() => fail(v, 2));
    await nextOpening(2);
    act(() => emit(videoEl(), "playing"));
    act(() => finish(videoEl()));
    await sleep(50);
    expect(events.length).toBeGreaterThanOrEqual(4);
    const json = JSON.stringify(events);
    for (const bad of ["http", "127.0.0.1", "/v/", "mock", "Boas-vindas", "Curso Aurora", "Google Drive", "token", "message", "url"]) {
      expect(json).not.toContain(bad);
    }
    const allowed = new Set(["type", "at", "courseId", "lessonId", "positionS", "durationS", "fromS", "direction", "code", "recoverable", "attempt", "attempts", "fromLessonId", "toLessonId"]);
    for (const e of events) for (const k of Object.keys(e)) expect(allowed.has(k), k).toBe(true);
  });
});
