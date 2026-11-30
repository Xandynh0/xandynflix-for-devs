// Etapa 6.4 — gamificação na interface: textos/estados (puros), meta de hoje na barra lateral,
// página Progresso (meta, sequência, nível, 14 dias, conquistas) e avisos no player.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import type { PulseOutcome, StudyStats } from "../../lib/ipc";
import { mockControl } from "../../lib/ipc-mock";
import { ACHIEVEMENT_IDS, freshProgress, mockStudy } from "../../lib/ipc-mock-progress";
import { installFakeMedia } from "../../test/media";
import { emitGameOutcome } from "./gameEvents";
import { toastConfig } from "./GameToasts";
import { achievementInfo, eventMessages, goalState, levelProgress, minutesLeft } from "./gamification";

const NOW = new Date(2026, 10, 25, 20, 0).getTime();
const stats = (over: Partial<StudyStats> = {}): StudyStats => ({ ...mockStudy(freshProgress(), NOW), ...over });
const outcome = (events: PulseOutcome["events"]): PulseOutcome => ({ accepted: true, creditedMs: 15_000, day: "2026-11-25", dayWatchedMs: 0, lessonWatchedMs: 0, events });

describe("gamificação (textos e estados)", () => {
  it("nomes das conquistas, inclusive categorias; id desconhecido não quebra", () => {
    expect(achievementInfo("first_lesson").title).toBe("Primeira aula");
    expect(achievementInfo("streak_7")).toMatchObject({ title: "Sequência de 7 dias", group: "Sequência" });
    expect(achievementInfo("hours_100")).toMatchObject({ title: "100 horas de estudo", group: "Horas" });
    expect(achievementInfo("first_module:banco-de-dados").title).toBe("Primeiro módulo · Banco de Dados");
    expect(achievementInfo("first_module:inteligencia-artificial").description).toContain("Inteligência Artificial");
    expect(achievementInfo("algo_novo")).toMatchObject({ title: "algo_novo", group: "Marcos" });
    // todas as conquistas do backend têm nome próprio
    expect(ACHIEVEMENT_IDS.every((id) => achievementInfo(id).title !== id)).toBe(true);
  });

  it("estado do dia: aberto, em risco (há sequência) e batida", () => {
    expect(goalState(stats())).toBe("open");
    expect(goalState(stats({ streak: { current: 3, best: 3, todayMet: false, atRisk: true } }))).toBe("at_risk");
    expect(goalState(stats({ goalMet: true, streak: { current: 4, best: 4, todayMet: true, atRisk: false } }))).toBe("met");
    expect(minutesLeft(stats({ todayWatchedMs: 41.5 * 60_000 }))).toBe(19);
    expect(minutesLeft(stats({ todayWatchedMs: 90 * 60_000 }))).toBe(0);
  });

  it("progresso do nível", () => {
    expect(levelProgress(stats({ xp: 200, level: 2, levelXp: 100, nextLevelXp: 300 }))).toBe(0.5);
    expect(levelProgress(stats({ xp: 0, level: 1, levelXp: 0, nextLevelXp: 100 }))).toBe(0);
  });

  it("avisos: só o que importa, com o XP do próprio evento, sem repetir submódulos", () => {
    expect(eventMessages(outcome([]))).toEqual([]);
    expect(
      eventMessages(
        outcome([
          { type: "daily_goal_met", day: "2026-11-25" },
          { type: "xp", kind: "daily_goal", amount: 30 },
          { type: "lesson_completed", lessonId: "v" },
          { type: "xp", kind: "lesson", amount: 10 },
          { type: "achievement", id: "first_lesson" },
          { type: "module_completed", moduleId: "s" },
          { type: "module_completed", moduleId: "m" },
          { type: "xp", kind: "module", amount: 50 },
        ]),
      ),
    ).toEqual(["Meta de hoje batida · +30 XP", "Aula concluída · +10 XP", "Conquista desbloqueada: Primeira aula", "Módulo concluído · +50 XP"]);
    // revisão de aula já concluída: sem evento de XP, sem "+XP"
    expect(eventMessages(outcome([{ type: "course_completed", courseId: "c" }]))).toEqual(["Curso concluído"]);
  });
});

// ---------------------------------------------------------------- telas

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
function setup(study: StudyStats | null) {
  mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString() });
  mockControl.state.progress.studyStats = study;
}
function go(hash: string) {
  window.location.hash = hash;
  render(<App />);
}

const unlockedSome = () =>
  stats({
    todayWatchedMs: 75 * 60_000,
    goalMet: true,
    streak: { current: 4, best: 9, todayMet: true, atRisk: false },
    totalWatchedMs: 11 * 3_600_000,
    xp: 920, // nível 4 começa em 600, nível 5 em 1.000
    level: 4,
    levelXp: 600,
    nextLevelXp: 1_000,
    recentDays: mockStudy(freshProgress(), NOW).recentDays.map((d, i) => (i >= 10 ? { ...d, watchedMs: (i === 13 ? 75 : 62) * 60_000, goalMet: true } : i === 9 ? { ...d, watchedMs: 20 * 60_000 } : d)),
    achievements: ACHIEVEMENT_IDS.map((id) =>
      ["first_lesson", "streak_3", "hours_10", "first_module:programacao"].includes(id) ? { id, unlockedAtMs: NOW - 86_400_000, day: "2026-11-24" } : { id, unlockedAtMs: null, day: null },
    ),
  });

describe("meta de hoje na barra lateral", () => {
  beforeEach(() => installFakeMedia());

  it("sem estudo hoje e sem sequência: 0/60 min, sem alarme", async () => {
    setup(null);
    go("#/");
    const w = await screen.findByTestId("study-widget");
    expect(w).toHaveTextContent("0 / 60 min");
    expect(w).toHaveAccessibleName(/Sequência de 0 dias\. Nível 1\. Ver progresso$/);
    expect(within(w).queryByText("Em risco")).not.toBeInTheDocument();
    expect(within(w).getByRole("progressbar", { name: "Meta de hoje" })).toHaveAttribute("aria-valuenow", "0");
  });

  it("sequência em risco: aviso e quanto falta", async () => {
    setup(stats({ todayWatchedMs: 25 * 60_000, streak: { current: 5, best: 5, todayMet: false, atRisk: true } }));
    go("#/");
    const w = await screen.findByTestId("study-widget");
    expect(within(w).getByText("Em risco")).toBeInTheDocument();
    expect(w).toHaveTextContent("Faltam 35 min para manter a sequência.");
    expect(w).toHaveAccessibleName(/Sequência em risco/);
  });

  it("meta batida; o bloco é um link (teclado) para a página Progresso", async () => {
    setup(unlockedSome());
    go("#/");
    const w = await screen.findByTestId("study-widget");
    expect(within(w).getByText("Batida")).toBeInTheDocument();
    expect(within(w).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100"); // 75/60 limitado
    expect(w.tagName).toBe("A");
    w.focus();
    expect(w).toHaveFocus();
    fireEvent.click(w);
    expect(await screen.findByRole("heading", { level: 1, name: "Progresso" })).toBeInTheDocument();
  });

  it("falha ao ler o painel: o bloco some (nada inventado)", async () => {
    setup(null);
    mockControl.state.progress.failProgress = true;
    go("#/");
    await screen.findByRole("heading", { name: "Meus cursos" }).catch(() => null);
    expect(screen.queryByTestId("study-widget")).not.toBeInTheDocument();
  });
});

describe("página Progresso", () => {
  beforeEach(() => installFakeMedia());

  it("navegação: item 'Progresso' ativo na barra lateral", async () => {
    setup(null);
    go("#/progresso");
    await screen.findByRole("heading", { level: 1, name: "Progresso" });
    const nav = screen.getByRole("navigation", { name: "Principal" });
    expect(within(nav).getByRole("link", { name: "Progresso" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Início" })).not.toHaveAttribute("aria-current");
  });

  it("começo do zero: tudo zerado e todas as conquistas bloqueadas", async () => {
    setup(null);
    go("#/progresso");
    const resumo = await screen.findByRole("region", { name: "Resumo" });
    expect(resumo).toHaveTextContent("0 / 60 min");
    expect(resumo).toHaveTextContent("Faltam 60 min para a meta.");
    expect(resumo).toHaveTextContent("0 dias");
    expect(resumo).toHaveTextContent("0 XP · faltam 100 para o nível 2");
    expect(screen.getByText(`0 de ${ACHIEVEMENT_IDS.length} desbloqueadas`)).toBeInTheDocument();
    expect(document.querySelectorAll("[data-unlocked]")).toHaveLength(0);
    expect(screen.getAllByText("Bloqueada")).toHaveLength(ACHIEVEMENT_IDS.length);
  });

  it("com histórico: meta, sequência, nível, 14 dias e conquistas desbloqueadas", async () => {
    const s = unlockedSome();
    setup(s);
    go("#/progresso");
    const resumo = await screen.findByRole("region", { name: "Resumo" });
    expect(resumo).toHaveTextContent("75 / 60 min");
    expect(resumo).toHaveTextContent("Meta de hoje cumprida.");
    expect(resumo).toHaveTextContent("4 dias");
    expect(resumo).toHaveTextContent("Melhor sequência: 9 dias");
    expect(resumo).toHaveTextContent("920 XP · faltam 80 para o nível 5");
    expect(within(resumo).getByRole("progressbar", { name: "Progresso para o nível 5" })).toHaveAttribute("aria-valuetext", "320 de 400 XP");
    expect(resumo).toHaveTextContent("Total estudado: 11 h");

    const chart = screen.getByRole("list", { name: "Minutos assistidos por dia" });
    const days = within(chart).getAllByRole("listitem");
    expect(days).toHaveLength(14);
    expect(days[13]).toHaveAccessibleName(`${s.today.slice(8, 10)}/${s.today.slice(5, 7)} (hoje): 75 min, meta batida`);
    expect(days[9]).toHaveAccessibleName(/: 20 min$/);
    expect(screen.getByText("4 de 14 com a meta batida")).toBeInTheDocument();

    expect(screen.getByText(`4 de ${ACHIEVEMENT_IDS.length} desbloqueadas`)).toBeInTheDocument();
    const prog = document.querySelector('[data-achievement="first_module:programacao"]')!;
    expect(prog).toHaveAttribute("data-unlocked");
    expect(prog).toHaveTextContent("Primeiro módulo · Programação");
    expect(prog).toHaveTextContent("Desbloqueada em 24/11");
    expect(document.querySelector('[data-achievement="streak_7"]')).not.toHaveAttribute("data-unlocked");
  });

  it("erro ao ler: mensagem e nova tentativa", async () => {
    setup(null);
    mockControl.state.progress.failProgress = true;
    go("#/progresso");
    expect(await screen.findByText("Não foi possível ler o progresso.")).toBeInTheDocument();
    mockControl.state.progress.failProgress = false;
    fireEvent.click(screen.getByRole("button", { name: /Tentar novamente/ }));
    expect(await screen.findByRole("region", { name: "Resumo" })).toBeInTheDocument();
  });
});

describe("avisos no player", () => {
  const saved = toastConfig.ms;
  beforeEach(async () => {
    await new Promise((r) => setTimeout(r, 150));
    installFakeMedia();
    setup(null);
  });
  afterEach(() => {
    toastConfig.ms = saved;
  });

  it("aparecem numa região educada, podem ser dispensados e somem sozinhos", async () => {
    toastConfig.ms = 300;
    go("#/assistir/c-aurora/v-a12");
    await screen.findByRole("region", { name: "Player" });
    const region = screen.getByRole("status", { name: "Avisos de progresso" });
    expect(region).toHaveAttribute("aria-live", "polite");
    act(() =>
      emitGameOutcome(
        outcome([
          { type: "lesson_completed", lessonId: "v-a12" },
          { type: "xp", kind: "lesson", amount: 10 },
          { type: "achievement", id: "first_lesson" },
        ]),
      ),
    );
    expect(within(region).getByText("Aula concluída · +10 XP")).toBeInTheDocument();
    expect(within(region).getByText("Conquista desbloqueada: Primeira aula")).toBeInTheDocument();
    fireEvent.click(within(region).getAllByRole("button", { name: "Dispensar aviso" })[0]);
    expect(within(region).queryByText("Aula concluída · +10 XP")).not.toBeInTheDocument();
    await waitFor(() => expect(within(region).queryByText(/Conquista desbloqueada/)).not.toBeInTheDocument());
  });

  it("pulso sem acontecimentos não gera aviso", async () => {
    go("#/assistir/c-aurora/v-a12");
    await screen.findByRole("region", { name: "Player" });
    act(() => emitGameOutcome(outcome([])));
    expect(within(screen.getByRole("status", { name: "Avisos de progresso" })).queryAllByRole("button")).toHaveLength(0);
  });
});
