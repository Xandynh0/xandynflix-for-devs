// Etapa 6.3 — progresso na interface: regras de leitura (puras) e telas contra o backend
// simulado (catálogo fictício). Curso Aurora: módulo 1 (v-a12 8 min, v-a13 12 min, v-a110 5 min)
// e módulo 2 (v-a21 20 min, v-a22 sem duração).
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { ProgressBar } from "../../components/ui/ProgressBar";
import type { CourseDetail, LessonProgress, LessonView, ModuleView } from "../../lib/ipc";
import { mockControl } from "../../lib/ipc-mock";
import { seedLesson } from "../../lib/ipc-mock-progress";
import { installFakeMedia, loadMetadata, setTime } from "../../test/media";
import { continueLesson, courseCounts, lessonRatio, moduleCounts, orderedLessons, resumePosition, toMap } from "./progress";

// ---------------------------------------------------------------- regras puras

const L = (id: string, min: number | null = 10): LessonView => ({ driveId: id, title: id, number: null, position: 1, durationMs: min == null ? null : min * 60_000, tags: [], attachments: [] });
const M = (id: string, lessons: LessonView[], modules: ModuleView[] = []): ModuleView =>
  ({ driveId: id, title: id, number: null, position: 1, lessons, modules, materials: [], groups: [], lessonCount: lessons.length, durationMs: 0 }) as ModuleView;
const lp = (lessonId: string, over: Partial<LessonProgress> = {}): LessonProgress => ({
  lessonId,
  courseId: "c",
  durationS: 600,
  positionS: 0,
  coveredS: 0,
  watchedMs: 0,
  completed: false,
  lastWatchedAtMs: 1,
  ...over,
});
const course = { lessons: [L("solta")], modules: [M("m1", [L("a"), L("b")], [M("s1", [L("c")])]), M("m2", [L("d")])] } as Pick<CourseDetail, "lessons" | "modules">;

describe("leitura do progresso (regras)", () => {
  it("ordem das aulas: soltas, depois módulos em profundidade (inclui submódulos)", () => {
    expect(orderedLessons(course).map((l) => l.driveId)).toEqual(["solta", "a", "b", "c", "d"]);
  });

  it("contagens de módulo (com submódulo) e de curso", () => {
    const map = toMap({ courseId: "c", lessons: [lp("a", { completed: true }), lp("c"), lp("fora-do-catalogo", { completed: true })] });
    expect(moduleCounts(course.modules[0], map)).toEqual({ total: 3, completed: 1, started: 2 });
    expect(courseCounts(course, map)).toEqual({ total: 5, completed: 1, started: 2 }); // aula fora do catálogo não conta
  });

  it("continuar: a última se não concluída; senão a próxima não concluída; senão a primeira pendente", () => {
    const none = toMap(null);
    expect(continueLesson(course, none)).toBeNull(); // nada iniciado → "Começar"
    const m1 = toMap({ courseId: "c", lessons: [lp("b", { lastWatchedAtMs: 5 })] });
    expect(continueLesson(course, m1)?.driveId).toBe("b");
    const m2 = toMap({ courseId: "c", lessons: [lp("b", { completed: true, lastWatchedAtMs: 5 }), lp("c", { completed: true, lastWatchedAtMs: 1 })] });
    expect(continueLesson(course, m2)?.driveId).toBe("d"); // pula a já concluída
    expect(continueLesson(course, m2, "c")?.driveId).toBe("d");
    const m3 = toMap({ courseId: "c", lessons: ["a", "b", "c", "d"].map((id) => lp(id, { completed: true })) });
    expect(continueLesson(course, m3, "d")?.driveId).toBe("solta"); // volta para a primeira pendente
    const all = toMap({ courseId: "c", lessons: ["solta", "a", "b", "c", "d"].map((id) => lp(id, { completed: true })) });
    expect(continueLesson(course, all)).toBeNull();
  });

  it("retomada: perto do início ou do fim começa do zero", () => {
    expect(resumePosition(null)).toBeNull();
    expect(resumePosition(lp("a", { positionS: 4 }))).toBeNull();
    expect(resumePosition(lp("a", { positionS: 120 }))).toBe(120);
    expect(resumePosition(lp("a", { positionS: 590 }))).toBeNull(); // últimos 15 s de 600
    expect(resumePosition(lp("a", { positionS: 300, durationS: null }), null)).toBe(300);
    expect(resumePosition(lp("a", { positionS: Number.NaN }))).toBeNull();
  });

  it("fração assistida da aula: trechos cobertos / duração; concluída = 100%", () => {
    expect(lessonRatio(undefined)).toBe(0);
    expect(lessonRatio(lp("a", { coveredS: 150 }))).toBe(0.25);
    expect(lessonRatio(lp("a", { coveredS: 150, durationS: null }), 300_000)).toBe(0.5);
    expect(lessonRatio(lp("a", { coveredS: 10, durationS: null }), null)).toBe(0);
    expect(lessonRatio(lp("a", { coveredS: 560, completed: true }))).toBe(1);
  });

  it("barra de progresso acessível, limitada a 0–100%", () => {
    render(
      <>
        <ProgressBar value={0.426} label="A" />
        <ProgressBar value={3} label="B" valueText="tudo" />
        <ProgressBar value={Number.NaN} label="C" />
      </>,
    );
    const [a, b, c] = screen.getAllByRole("progressbar");
    expect(a).toHaveAttribute("aria-valuenow", "43");
    expect(a).toHaveAccessibleName("A");
    expect(b).toHaveAttribute("aria-valuenow", "100");
    expect(b).toHaveAttribute("aria-valuetext", "tudo");
    expect(c).toHaveAttribute("aria-valuenow", "0");
  });
});

// ---------------------------------------------------------------- telas

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
const synced = () => mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString() });
const seed = (lessonId: string, over: Partial<LessonProgress> = {}) =>
  seedLesson(mockControl.state.progress, { lessonId, courseId: lessonId.startsWith("v-o") ? "c-orbita" : "c-aurora", ...over });

function go(hash: string) {
  window.location.hash = hash;
  render(<App />);
}

describe("progresso nas telas", () => {
  beforeEach(async () => {
    // o pulso de fechamento do teste anterior (60 ms simulados) termina antes do novo estado
    await new Promise((r) => setTimeout(r, 150));
    synced();
    installFakeMedia();
  });

  it("sem histórico nada de progresso aparece (nenhum dado inventado)", async () => {
    go("#/");
    const hero = await screen.findByRole("region", { name: "Curso em destaque" });
    expect(within(hero).getByText(/Em destaque/)).toBeInTheDocument();
    expect(await within(hero).findByRole("button", { name: "Começar curso" })).toBeInTheDocument();
    await screen.findByRole("heading", { name: "Meus cursos" });
    // só a meta de hoje (0 de 60 min, dado real) na barra lateral; nada de progresso de curso
    expect(screen.queryAllByRole("progressbar").map((b) => b.getAttribute("aria-label"))).toEqual(["Meta de hoje"]);
    expect(screen.queryByLabelText("Visão geral do progresso")).not.toBeInTheDocument();
  });

  it("página do curso: barra do curso, módulos, aulas concluídas/em andamento e 'Continuar curso'", async () => {
    seed("v-a12", { completed: true, coveredS: 470, durationS: 480, lastWatchedAtMs: 10 });
    seed("v-a13", { coveredS: 180, durationS: 720, positionS: 200, lastWatchedAtMs: 20 });
    go("#/curso/c-aurora");
    const h1 = await screen.findByRole("heading", { level: 1 });
    const header = h1.closest("header")!;
    const bar = await within(header).findByRole("progressbar", { name: "Progresso do curso" });
    expect(bar).toHaveAttribute("aria-valuenow", "20");
    expect(bar).toHaveAttribute("aria-valuetext", "1 de 5 aulas concluídas");
    expect(within(header).getByText("1 de 5 aulas concluídas · 20%")).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "Continuar curso" })).toBeInTheDocument();

    const mod1 = screen.getByRole("region", { name: "Módulo 1 Primeiros raios" });
    expect(within(mod1).getByRole("button", { name: /1\/3 aulas concluídas/ })).toBeInTheDocument();
    expect(within(mod1).getByRole("link", { name: "Assistir aula 1.2: Boas-vindas à aurora, concluída" })).toBeInTheDocument();
    const inProgress = within(mod1).getByRole("link", { name: "Assistir aula 1.3: Desafio do horizonte, 25% assistida" });
    expect(within(inProgress).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
    expect(inProgress).toHaveTextContent("Continuar");
    expect(within(mod1).getByRole("link", { name: "Assistir aula 1.10: Fim do módulo fictício" })).toHaveTextContent("Assistir");

    fireEvent.click(within(header).getByRole("button", { name: "Continuar curso" }));
    await waitFor(() => expect(window.location.hash).toBe("#/assistir/c-aurora/v-a13"));
  });

  it("módulo e curso concluídos são marcados; o botão vira 'Assistir de novo'", async () => {
    for (const id of ["v-o11", "v-o12"]) seed(id, { completed: true, coveredS: 600 });
    go("#/curso/c-orbita");
    const h1 = await screen.findByRole("heading", { level: 1 });
    const header = h1.closest("header")!;
    expect(await within(header).findByText("Concluído")).toBeInTheDocument();
    expect(within(header).getByRole("progressbar", { name: "Progresso do curso" })).toHaveAttribute("aria-valuenow", "100");
    expect(within(header).getByRole("button", { name: "Assistir de novo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Módulo 1 Lançamento.*Concluído/ })).toBeInTheDocument();
  });

  it("biblioteca: barra no cartão, selo de concluído e visão geral", async () => {
    seed("v-a12", { completed: true });
    for (const id of ["v-o11", "v-o12"]) seed(id, { completed: true });
    go("#/");
    const overview = await screen.findByLabelText("Visão geral do progresso");
    expect(overview).toHaveTextContent("1 em andamento · 1 concluído");
    const aurora = await screen.findByRole("progressbar", { name: "Progresso do curso Curso Aurora" });
    expect(aurora).toHaveAttribute("aria-valuetext", "1 de 5 aulas concluídas (20%)");
    const orbita = screen.getByRole("progressbar", { name: "Progresso do curso Curso Órbita Baixa" });
    expect(orbita).toHaveAttribute("aria-valuenow", "100");
    const tile = orbita.closest("li")!;
    expect(within(tile).getByText("Concluído")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar", { name: "Progresso do curso Curso Zênite" })).not.toBeInTheDocument();
  });

  it("hero: 'Continuar assistindo' na última aula, com barras separadas de aula e curso", async () => {
    seed("v-o11", { coveredS: 90, durationS: 360, positionS: 95, lastWatchedAtMs: 50 });
    seed("v-a12", { completed: true, lastWatchedAtMs: 10 });
    go("#/");
    const hero = await screen.findByRole("region", { name: "Curso em destaque" });
    await within(hero).findByText(/Continuar assistindo/);
    expect(within(hero).getByRole("heading", { level: 2 })).toHaveTextContent("Curso Órbita Baixa");
    expect(await within(hero).findByText("Contagem regressiva")).toBeInTheDocument();
    expect(within(hero).getByRole("progressbar", { name: "Progresso da aula" })).toHaveAttribute("aria-valuenow", "25");
    expect(within(hero).getByRole("progressbar", { name: "Progresso do curso" })).toHaveAttribute("aria-valuetext", "0 de 2 aulas concluídas (0%)");
    fireEvent.click(within(hero).getByRole("button", { name: "Continuar assistindo" }));
    await waitFor(() => expect(window.location.hash).toBe("#/assistir/c-orbita/v-o11"));
  });

  it("hero: última aula concluída → segue para a próxima não concluída", async () => {
    seed("v-a12", { completed: true, positionS: 478, lastWatchedAtMs: 30 });
    go("#/");
    const hero = await screen.findByRole("region", { name: "Curso em destaque" });
    expect(await within(hero).findByText("Desafio do horizonte")).toBeInTheDocument();
    expect(within(hero).getByRole("progressbar", { name: "Progresso da aula" })).toHaveAttribute("aria-valuenow", "0");
    expect(within(hero).getByRole("progressbar", { name: "Progresso do curso" })).toHaveAttribute("aria-valuenow", "20");
  });

  it("hero: curso todo concluído", async () => {
    for (const id of ["v-o11", "v-o12"]) seed(id, { completed: true, lastWatchedAtMs: 40 });
    go("#/");
    const hero = await screen.findByRole("region", { name: "Curso em destaque" });
    expect(await within(hero).findByText(/Curso concluído/)).toBeInTheDocument();
    expect(within(hero).getByRole("button", { name: "Assistir de novo" })).toBeInTheDocument();
    expect(within(hero).queryByRole("progressbar", { name: "Progresso da aula" })).not.toBeInTheDocument();
  });

  it("hero: progresso de curso que saiu do catálogo volta ao destaque", async () => {
    seed("v-x", { courseId: "c-removido", lastWatchedAtMs: 99 });
    go("#/");
    const hero = await screen.findByRole("region", { name: "Curso em destaque" });
    expect(await within(hero).findByText(/Em destaque/)).toBeInTheDocument();
  });

  it("player: retoma da posição salva e avisa", async () => {
    seed("v-a13", { positionS: 125, durationS: 720 });
    go("#/assistir/c-aurora/v-a13");
    await screen.findByRole("region", { name: "Player" });
    const v = () => document.querySelector("video") as HTMLVideoElement;
    await waitFor(() => expect(v().getAttribute("src")).toContain("/v/v-a13"));
    await act(() => new Promise((r) => setTimeout(r, 120))); // progresso salvo chega (60 ms simulados)
    act(() => loadMetadata(v(), 720));
    await waitFor(() => expect(v().currentTime).toBe(125));
    expect(screen.getByText("Continuando de 2:05")).toBeInTheDocument();
  });

  it("player: posição no fim da aula não é retomada", async () => {
    seed("v-a13", { positionS: 715, durationS: 720, completed: true });
    go("#/assistir/c-aurora/v-a13");
    const v = () => document.querySelector("video") as HTMLVideoElement;
    await waitFor(() => expect(v()?.getAttribute("src")).toContain("/v/v-a13"));
    await act(() => new Promise((r) => setTimeout(r, 120)));
    act(() => loadMetadata(v(), 720));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(v().currentTime).toBe(0);
    expect(screen.queryByText(/Continuando de/)).not.toBeInTheDocument();
  });

  it("player: progresso que chega depois dos metadados também retoma (se o usuário não moveu)", async () => {
    seed("v-a12", { positionS: 60, durationS: 480 });
    go("#/assistir/c-aurora/v-a12");
    const v = () => document.querySelector("video") as HTMLVideoElement;
    await waitFor(() => expect(v()?.getAttribute("src")).toContain("/v/v-a12"));
    act(() => loadMetadata(v(), 480)); // antes da resposta do progresso
    await waitFor(() => expect(v().currentTime).toBe(60));
  });

  it("player: lista de aulas marca as concluídas", async () => {
    seed("v-a12", { completed: true });
    go("#/assistir/c-aurora/v-a13");
    await screen.findByRole("region", { name: "Player" });
    if (!screen.queryByRole("complementary", { name: "Aulas do módulo Primeiros raios" })) fireEvent.click(screen.getByRole("button", { name: "Aulas do módulo" }));
    const list = await screen.findByRole("complementary", { name: "Aulas do módulo Primeiros raios" });
    const done = await within(list).findByText("Concluída");
    expect(done.closest("a")).toHaveTextContent("Boas-vindas à aurora");
    expect(within(list).getAllByText("Concluída")).toHaveLength(1);
  });
});

describe("player → telas de progresso", () => {
  beforeEach(async () => {
    await new Promise((r) => setTimeout(r, 150));
    synced();
    installFakeMedia();
  });

  it("ao voltar do player, a página do curso já mostra a aula como iniciada (pulso de fechamento gravado)", async () => {
    go("#/assistir/c-aurora/v-a12");
    const v = () => document.querySelector("video") as HTMLVideoElement;
    await waitFor(() => expect(v()?.getAttribute("src")).toContain("/v/v-a12"));
    act(() => loadMetadata(v(), 480));
    await waitFor(() => expect(mockControl.state.progress.pulses.length).toBe(1));
    act(() => setTime(v(), 30));
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao curso" }));
    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(mockControl.state.progress.pulses.at(-1)!.playing).toBe(false));
    // a aula aparece como iniciada (o registro existe), sem inventar porcentagem
    expect(await screen.findByRole("link", { name: /Assistir aula 1\.2: Boas-vindas à aurora, \d+% assistida/ })).toBeInTheDocument();
  });
});
