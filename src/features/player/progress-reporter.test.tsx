// Etapa 6.2 — o player só reporta o estado REAL da reprodução (pulsos). Tempo, XP e conclusão
// são calculados no backend (testes em Rust: crates/store/tests/gamification.rs).
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import type { PulseDto, PulseOutcome } from "../../lib/ipc";
import { mockControl } from "../../lib/ipc-mock";
import { emit, fail, finish, installFakeMedia, loadMetadata, setTime } from "../../test/media";
import { PulseReporter, pulseConfig } from "./progressReporter";
import { recoveryConfig } from "./VideoPlayer";

const ok: PulseOutcome = { accepted: true, creditedMs: 0, day: "2026-11-25", dayWatchedMs: 0, lessonWatchedMs: 0, events: [] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("PulseReporter (máquina de pulsos)", () => {
  const make = (send?: (p: PulseDto) => Promise<PulseOutcome>) => {
    const sent: PulseDto[] = [];
    const r = new PulseReporter({
      courseId: "c-1",
      lessonId: "v-1",
      sessionId: "sessao-teste-1",
      send: send ?? (async (p) => (sent.push(p), ok)),
    });
    return { r, sent };
  };
  const brief = (p: PulseDto) => [p.seq, p.playing, p.positionS, p.played];

  it("pulsa só nas mudanças de estado e nos ticks enquanto toca, com trechos contínuos", async () => {
    const { r, sent } = make();
    r.tick(0, 600); // parado: nada a creditar
    r.set(false, 0, 600); // sem mudança
    r.set(true, 0, 600);
    r.set(true, 3, 600); // sem mudança
    r.tick(15, 600);
    r.tick(30, 600);
    r.set(false, 34.5, 600);
    r.tick(40, 600); // pausado
    await r.flushed();
    expect(sent.map(brief)).toEqual([
      [1, true, 0, null],
      [2, true, 15, [0, 15]],
      [3, true, 30, [15, 30]],
      [4, false, 34.5, [30, 34.5]],
    ]);
    expect(new Set(sent.map((p) => p.sessionId))).toEqual(new Set(["sessao-teste-1"]));
    expect(sent.every((p) => p.courseId === "c-1" && p.lessonId === "v-1" && p.durationS === 600)).toBe(true);
    expect(sent[0].tzOffsetMin).toBe(new Date().getTimezoneOffset());
  });

  it("salto fecha o trecho antes dele; nenhum trecho contém o salto", async () => {
    const { r, sent } = make();
    r.set(true, 0, 600);
    r.seek(20, 580, 600); // avanço até perto do fim
    r.tick(595, 600);
    r.seek(595, 100, 600); // retrocesso
    r.set(false, 110, 600);
    await r.flushed();
    // o retrocesso logo após o tick ainda pulsa (credita o tempo), mas sem trecho
    expect(sent.map((p) => p.played)).toEqual([null, [0, 20], [580, 595], null, [100, 110]]);
    // parado, o salto só move o início do próximo trecho (sem pulso)
    r.seek(110, 300, 600);
    r.set(true, 300, 600);
    r.set(false, 310, 600);
    await r.flushed();
    expect(sent.slice(-2).map((p) => p.played)).toEqual([null, [300, 310]]);
    expect(sent.length).toBe(7);
  });

  it("retrocesso sem avanço não gera trecho negativo; valores inválidos viram 0", async () => {
    const { r, sent } = make();
    r.set(true, Number.NaN, Number.POSITIVE_INFINITY);
    r.set(false, -5, null);
    await r.flushed();
    expect(sent.map((p) => [p.positionS, p.durationS, p.played])).toEqual([
      [0, null, null],
      [0, null, null],
    ]);
  });

  it("fechar envia o último trecho uma vez; depois disso nada sai", async () => {
    const { r, sent } = make();
    r.set(true, 0, 600);
    r.close(12, 600);
    r.close(13, 600);
    r.set(true, 13, 600);
    r.tick(20, 600);
    await r.flushed();
    expect(sent.map(brief)).toEqual([
      [1, true, 0, null],
      [2, false, 12, [0, 12]],
    ]);
  });

  it("aula recusada pelo backend encerra a sessão; falha de gravação não", async () => {
    let fails: unknown = { code: "internal", message: "x" };
    const seen: number[] = [];
    const { r } = make(async (p) => {
      seen.push(p.seq);
      if (fails) throw fails;
      return ok;
    });
    r.set(true, 0, 600);
    await r.flushed();
    expect(r.isStopped).toBe(false);
    r.tick(15, 600);
    fails = { code: "invalid", message: "Aula não encontrada neste curso." };
    r.tick(30, 600);
    await r.flushed();
    expect(r.isStopped).toBe(true);
    r.tick(45, 600);
    await r.flushed();
    expect(seen).toEqual([1, 2, 3]);
  });

  it("os pulsos saem em ordem mesmo com respostas lentas", async () => {
    const order: number[] = [];
    const { r } = make(async (p) => {
      await sleep(p.seq === 1 ? 30 : 1);
      order.push(p.seq);
      return ok;
    });
    r.set(true, 0, 600);
    r.tick(15, 600);
    r.set(false, 20, 600);
    await r.flushed();
    expect(order).toEqual([1, 2, 3]);
  });
});

// ---------------------------------------------------------------- player real (jsdom)

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
const videoEl = () => document.querySelector("video") as HTMLVideoElement;
const pulses = () => mockControl.state.progress.pulses;
const states = () => pulses().map((p) => p.playing);
const savedInterval = pulseConfig.intervalMs;
const savedRecovery = { ...recoveryConfig, delaysMs: [...recoveryConfig.delaysMs] };

function setVisibility(v: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });
  document.dispatchEvent(new Event("visibilitychange"));
}

async function open(lesson = "v-a12", duration = 600) {
  window.location.hash = `#/assistir/c-aurora/${lesson}`;
  const view = render(<App />);
  await screen.findByRole("region", { name: "Player" });
  await waitFor(() => expect(videoEl().getAttribute("src")).toContain(`/v/${lesson}`));
  act(() => loadMetadata(videoEl(), duration));
  await waitFor(() => expect(pulses().length).toBe(1));
  return { v: videoEl(), view };
}

const count = (n: number) => waitFor(() => expect(pulses().length).toBe(n));

describe("player → pulsos de progresso", () => {
  beforeEach(async () => {
    await sleep(150);
    mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString() });
    installFakeMedia();
    Object.assign(recoveryConfig, { delaysMs: [20, 20, 20], stableMs: 300, stallCheckMs: 600_000 });
  });
  afterEach(() => {
    pulseConfig.intervalMs = savedInterval;
    Object.assign(recoveryConfig, savedRecovery);
    setVisibility("visible");
  });

  it("começar a tocar abre a sessão; pausar fecha o trecho tocado", async () => {
    const { v } = await open();
    expect(pulses()[0]).toMatchObject({ seq: 1, courseId: "c-aurora", lessonId: "v-a12", playing: true, played: null, durationS: 600 });
    act(() => setTime(v, 42));
    fireEvent.click(screen.getByRole("button", { name: "Pausar" }));
    await count(2);
    expect(pulses()[1]).toMatchObject({ seq: 2, playing: false, positionS: 42, played: [0, 42] });
    fireEvent.click(screen.getByRole("button", { name: "Reproduzir" }));
    await count(3);
    expect(pulses()[2]).toMatchObject({ playing: true, played: null });
    expect(new Set(pulses().map((p) => p.sessionId)).size).toBe(1);
  });

  it("avançar envia o trecho anterior ao salto e recomeça no destino", async () => {
    const { v } = await open();
    act(() => setTime(v, 20));
    fireEvent.click(screen.getByRole("button", { name: "Avançar 10 segundos" }));
    await count(2);
    expect(pulses()[1]).toMatchObject({ playing: true, positionS: 20, played: [0, 20] });
    act(() => setTime(v, 45));
    fireEvent.click(screen.getByRole("button", { name: "Pausar" }));
    await count(3);
    expect(pulses()[2]).toMatchObject({ playing: false, played: [30, 45] });
  });

  it("carregando/travado não conta; volta a contar quando os dados chegam", async () => {
    const { v } = await open();
    act(() => setTime(v, 10));
    act(() => emit(v, "waiting"));
    await count(2);
    expect(pulses()[1]).toMatchObject({ playing: false, played: [0, 10] });
    act(() => emit(v, "playing"));
    await count(3);
    expect(states()).toEqual([true, false, true]);
  });

  it("janela minimizada/oculta não conta; visível de novo volta a contar", async () => {
    await open();
    act(() => setVisibility("hidden"));
    await count(2);
    act(() => setVisibility("visible"));
    await count(3);
    expect(states()).toEqual([true, false, true]);
  });

  it("fim do vídeo para a contagem com o trecho até o fim", async () => {
    const { v } = await open();
    act(() => setTime(v, 590));
    act(() => finish(v));
    await count(2);
    expect(pulses()[1]).toMatchObject({ playing: false, positionS: 600, played: [0, 600] });
  });

  it("erro na reprodução envia 'parado' e a recuperação não conta como tocando", async () => {
    const { v } = await open();
    act(() => setTime(v, 8));
    act(() => fail(v, 2));
    await count(2);
    expect(pulses()[1]).toMatchObject({ playing: false, played: [0, 8] });
  });

  it("enquanto toca, pulsa periodicamente com o trecho do intervalo", async () => {
    pulseConfig.intervalMs = 120;
    const { v } = await open();
    act(() => setTime(v, 15));
    // um tick pode ter saído antes (sem avanço = sem trecho); o seguinte leva [0, 15]
    await waitFor(() => expect(pulses().some((p) => p.played?.[1] === 15)).toBe(true));
    const tick = pulses().find((p) => p.played?.[1] === 15)!;
    expect(tick).toMatchObject({ playing: true, played: [0, 15] });
    expect(pulses().slice(1).every((p) => p.playing && p.seq > 1)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Pausar" }));
    const n = await waitFor(() => {
      expect(pulses().at(-1)!.playing).toBe(false);
      return pulses().length;
    });
    await act(() => sleep(400)); // pausado: nenhum pulso periódico
    expect(pulses().length).toBe(n);
  });

  it("sair do player encerra a sessão com o último trecho", async () => {
    const { v, view } = await open();
    act(() => setTime(v, 33));
    view.unmount();
    await count(2);
    expect(pulses()[1]).toMatchObject({ playing: false, positionS: 33, played: [0, 33] });
  });

  it("trocar de aula abre outra sessão", async () => {
    const { v } = await open("v-a12");
    act(() => setTime(v, 5));
    fireEvent.click(screen.getAllByRole("button", { name: "Próxima aula" })[0]);
    await count(2);
    expect(pulses()[1]).toMatchObject({ lessonId: "v-a12", playing: false, played: [0, 5] });
    await waitFor(() => expect(videoEl().getAttribute("src")).not.toContain("/v/v-a12"));
    act(() => loadMetadata(videoEl(), 300));
    await count(3);
    expect(pulses()[2].lessonId).not.toBe("v-a12");
    expect(pulses()[2].sessionId).not.toBe(pulses()[0].sessionId);
    expect(pulses()[2]).toMatchObject({ seq: 1, playing: true });
  });
});
