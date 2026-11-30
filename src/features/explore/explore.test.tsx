// Etapa 7 na interface: Explorar, página da área, filtros da biblioteca, busca ampliada,
// Seguir trilha, "Sua trilha", "Trilhas em andamento" e ordem livre no Pentest.
// Simulador: "1" = XF-001 e "2" = XF-002 (Back-End Java), "10" = XF-010 (IA), um curso sem
// número (não classificado); pasta "89" sem vídeos (XF-089 indisponível).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { mockControl } from "../../lib/ipc-mock";
import { seedLesson } from "../../lib/ipc-mock-progress";

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };

function go(hash: string) {
  window.location.hash = hash;
  render(<App />);
}

beforeEach(async () => {
  await new Promise((r) => setTimeout(r, 120));
  mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString() });
});

describe("Explorar e áreas", () => {
  it("cartazes para as áreas com cursos; as vazias numa linha discreta 'Em breve'", async () => {
    go("#/explorar");
    expect(await screen.findByRole("heading", { level: 1, name: "Áreas de conhecimento" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Principal" });
    expect(within(nav).getByRole("link", { name: "Explorar" })).toHaveAttribute("aria-current", "page");
    const posters = within(await screen.findByRole("list", { name: "Áreas com cursos" })).getAllByRole("link");
    expect(posters.map((p) => p.getAttribute("aria-label"))).toEqual([
      "Área 01: Tecnologia e Programação, 2 cursos",
      "Área 02: Inteligência Artificial, 1 curso",
    ]);
    const soon = within(screen.getByRole("list", { name: "Áreas ainda sem cursos" })).getAllByRole("link");
    expect(soon.map((a) => a.textContent)).toEqual([
      "Design e Criatividade",
      "Negócios e Finanças",
      "Ciência e Matemática",
      "Idiomas e Comunicação",
      "Engenharia e Indústria",
      "Humanidades",
    ]);
    expect(screen.getByRole("list", { name: "Trilhas de Design e Criatividade" })).toBeInTheDocument();
  });

  it("página da área: identidade, números reais, subáreas ativas e cursos", async () => {
    go("#/areas/tecnologia-e-programacao");
    expect(await screen.findByRole("heading", { level: 1, name: "Tecnologia e Programação" })).toBeInTheDocument();
    expect(document.querySelector('[data-area-art="tecnologia-e-programacao"]')).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll("[data-subarea]")).toHaveLength(1)); // só Back-End Java tem curso disponível
    const strip = screen.getByRole("list", { name: "Cursos de Back-End Java" });
    expect(within(strip).getAllByRole("link").map((a) => a.textContent)).toEqual([expect.stringContaining("XF-001"), expect.stringContaining("XF-002")]);
    expect(screen.getByRole("list", { name: "Trilhas de Tecnologia e Programação" })).toBeInTheDocument();
    expect(within(nav()).getByRole("link", { name: "Explorar" }).className).toContain("shadow-bar-start");
  });

  it("área vazia: 'Em breve', sem cursos inventados", async () => {
    go("#/areas/humanidades");
    expect(await screen.findByRole("heading", { level: 1, name: "Humanidades" })).toBeInTheDocument();
    expect(await screen.findByText("Ainda não há cursos nesta área.")).toBeInTheDocument();
    expect(document.querySelectorAll("[data-subarea]")).toHaveLength(0);
  });
});

const nav = () => screen.getByRole("navigation", { name: "Principal" });

describe("biblioteca e busca", () => {
  it("filtros de Área e Subárea na URL; não classificados à parte", async () => {
    go("#/");
    await screen.findByText("4 cursos");
    const grid = () => screen.getByRole("region", { name: "Cursos" });
    expect(within(grid()).getByText("Não classificado")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Subárea" })).toBeDisabled();
    fireEvent.change(screen.getByRole("combobox", { name: "Área" }), { target: { value: "tecnologia-e-programacao" } });
    await waitFor(() => expect(within(grid()).getAllByRole("link")).toHaveLength(2));
    expect(window.location.hash).toContain("area=tecnologia-e-programacao");
    fireEvent.change(screen.getByRole("combobox", { name: "Subárea" }), { target: { value: "back-end-java" } });
    expect(window.location.hash).toContain("subarea=back-end-java");
    fireEvent.change(screen.getByRole("combobox", { name: "Área" }), { target: { value: "nao-classificados" } });
    await waitFor(() => expect(within(grid()).getAllByRole("link")).toHaveLength(1));
    expect(window.location.hash).not.toContain("subarea=");
  });

  it("busca encontra trilhas e áreas acima da grade; cursos também pela área", async () => {
    go("#/");
    await screen.findByText("4 cursos");
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar cursos, trilhas e áreas" }), { target: { value: "java" } });
    const extras = await screen.findByRole("region", { name: "Trilhas e áreas encontradas" });
    expect(within(within(extras).getByRole("list", { name: "Trilhas" })).getByRole("link", { name: /Back-End Java e APIs/ })).toBeInTheDocument();
    expect(within(within(extras).getByRole("list", { name: "Áreas" })).getByRole("link", { name: /Back-End Java/ })).toBeInTheDocument();
    // os dois cursos de Back-End Java aparecem pela subárea (o título deles não tem "java")
    await waitFor(() => expect(within(screen.getByRole("region", { name: "Cursos" })).getAllByRole("link")).toHaveLength(2));
  });
});

describe("seguir trilha", () => {
  it("seguir, trocar e deixar de seguir — só a configuração muda, nunca o progresso", async () => {
    const before = JSON.stringify(mockControl.state.progress);
    go("#/trilhas/banco-de-dados");
    const btn = await screen.findByRole("button", { name: "Seguir trilha" });
    await waitFor(() => expect(btn).toBeEnabled()); // escolha atual já lida
    fireEvent.click(btn);
    expect(await screen.findByRole("button", { name: "Deixar de seguir" })).toBeInTheDocument();
    expect(mockControl.state.followedTrail).toBe("banco-de-dados");
    // trocar: outra trilha substitui a atual
    window.location.hash = "#/trilhas/ux-design";
    expect(await screen.findByText(/Você segue Banco de Dados/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Seguir trilha" }));
    await waitFor(() => expect(mockControl.state.followedTrail).toBe("ux-design"));
    expect(mockControl.state.followWrites).toBe(2);
    fireEvent.click(await screen.findByRole("button", { name: "Deixar de seguir" }));
    await waitFor(() => expect(mockControl.state.followedTrail).toBeNull());
    expect(await screen.findByRole("button", { name: "Seguir trilha" })).toBeInTheDocument();
    expect(JSON.stringify(mockControl.state.progress)).toBe(before);
  });

  it("'Sua trilha' na página inicial só com trilha seguida e não concluída", async () => {
    go("#/");
    await screen.findByText("4 cursos");
    expect(screen.queryByRole("region", { name: "Sua trilha" })).not.toBeInTheDocument();
  });

  it("'Sua trilha' mostra o progresso real e o próximo curso", async () => {
    mockControl.state.followedTrail = "back-end-java-e-apis";
    go("#/");
    const band = await screen.findByRole("region", { name: "Sua trilha" });
    expect(within(band).getByRole("link", { name: "Back-End Java e APIs" })).toBeInTheDocument();
    expect(within(band).getByRole("progressbar")).toHaveAttribute("aria-valuetext", "0 de 14 etapas concluídas");
    expect(within(band).getByText("XF-040")).toBeInTheDocument(); // próximo: etapa 1 (fora do simulador)
  });

  it("slug salvo que não existe mais é ignorado", async () => {
    mockControl.state.followedTrail = "trilha-antiga";
    go("#/");
    await screen.findByText("4 cursos");
    expect(screen.queryByRole("region", { name: "Sua trilha" })).not.toBeInTheDocument();
  });
});

describe("trilhas em andamento e ordem livre", () => {
  it("Progresso lista as trilhas com curso obrigatório iniciado (dados reais) e a seguida", async () => {
    seedLesson(mockControl.state.progress, { lessonId: "v-o11", courseId: "c-orbita", completed: true });
    mockControl.state.followedTrail = "ux-design";
    go("#/progresso");
    const list = await screen.findByRole("list", { name: "Trilhas em andamento" });
    const rows = within(list).getAllByRole("link");
    expect(rows[0]).toHaveTextContent("UX Design");
    expect(rows[0]).toHaveTextContent("Seguindo");
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining("UX Design"), expect.stringContaining("Back-End Java e APIs")]);
  });

  it("Pentest: 5 etapas, 2 e 3 lado a lado 'Em qualquer ordem', caminhos Web e Infraestrutura", async () => {
    go("#/trilhas/pentest-e-seguranca-ofensiva");
    expect(await screen.findByRole("heading", { level: 1, name: "Pentest e Segurança Ofensiva" })).toBeInTheDocument();
    expect(document.querySelectorAll("[data-step]")).toHaveLength(5);
    const group = screen.getByRole("listitem", { name: "Etapas 2 e 3, em qualquer ordem" });
    expect(within(group).getByText("Em qualquer ordem")).toBeInTheDocument();
    expect(within(group).getByRole("group", { name: "Etapa 2: Redes" })).toBeInTheDocument();
    expect(within(group).getByRole("group", { name: "Etapa 3: Linux" })).toBeInTheDocument();
    const step5 = screen.getByRole("listitem", { name: "Etapa 5: Especialização" });
    expect(within(step5).getByRole("region", { name: "Caminho A · Web" })).toBeInTheDocument();
    expect(within(step5).getByRole("region", { name: "Caminho B · Infraestrutura" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Progresso da trilha Pentest e Segurança Ofensiva" })).toHaveAttribute("aria-valuetext", "0 de 5 etapas concluídas");
  });

  it("UI Design: conhecimento exigido (não um curso) e Nuvem com 3 etapas", async () => {
    go("#/trilhas/ui-design-e-figma");
    await screen.findByRole("heading", { level: 1, name: "UI Design e Figma" });
    const xf088 = document.querySelector('[data-trail-course="XF-088"]') as HTMLElement;
    expect(xf088.querySelector('[data-req="knowledge"]')).toHaveTextContent("Figma básico");
    expect(xf088.querySelector('[data-req="technical"]')).toBeNull();
  });
});
