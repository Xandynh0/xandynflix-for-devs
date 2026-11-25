// Tela de revisão contra o backend simulado (pendências fictícias).
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { mockControl } from "../../lib/ipc-mock";

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
const synced = (over: Record<string, unknown> = {}) =>
  mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString(), ...over });

async function openReview() {
  render(<App />);
  const nav = await screen.findByRole("navigation", { name: "Principal" });
  fireEvent.click(within(nav).getByRole("link", { name: /Revisão/ }));
  await screen.findByRole("heading", { level: 1, name: "Revisão" });
}

describe("revisão de pendências (somente consulta)", () => {
  beforeEach(() => synced());

  it("lista, agrupa por categoria na ordem fixa e mostra contagem na barra lateral", async () => {
    await openReview();
    expect(await screen.findByText("6 itens pendentes")).toBeInTheDocument();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual([
      "Itens desconhecidos1",
      "Pastas vazias ou auxiliares1",
      "Materiais sem associação segura2",
      "Estruturas ambíguas1",
      "Numeração incompatível1",
    ]);
    const nav = screen.getByRole("navigation", { name: "Principal" });
    expect(within(nav).getByLabelText("6 pendentes")).toHaveTextContent("6");
  });

  it("mostra tipo, motivo em linguagem simples, confiança, nome original e caminho", async () => {
    await openReview();
    const row = (await screen.findByText("Fora do lugar")).closest("li")!;
    expect(within(row).getByText("Vídeo")).toBeInTheDocument();
    expect(within(row).getByText("A numeração do nome não corresponde ao módulo ou curso em que o item está.")).toBeInTheDocument();
    expect(within(row).queryByText(/STRUCTURE_MATCH|PATTERN_PROVEN/)).not.toBeInTheDocument(); // só os motivos da pendência
    expect(within(row).getByText("Confiança baixa")).toBeInTheDocument();
    expect(within(row).getByLabelText("Localização")).toHaveTextContent("Backup de cursos › 10 - Curso Zênite (2h) › Mod 01 - Ponto mais alto");
    expect(within(row).getByText("Nome original: 3.1 - Fora do lugar.mp4")).toBeInTheDocument();
    expect(screen.getAllByText("Confiança baixa")).toHaveLength(6);
    const amb = (await screen.findByText("notas")).closest("li")!;
    expect(within(amb).getByText("O material poderia pertencer a mais de uma aula, então não foi anexado a nenhuma.")).toBeInTheDocument();
    const aux = screen.getByText("50 lista auxiliar", { selector: "p" }).closest("li")!;
    expect(within(aux).getByText("Pasta")).toBeInTheDocument();
  });

  it("abre a localização na estrutura original do Drive (somente leitura)", async () => {
    await openReview();
    const aux = (await screen.findByText("50 lista auxiliar", { selector: "p" })).closest("li")!;
    fireEvent.click(within(aux).getByRole("link", { name: "Ver na estrutura do Drive" }));
    expect(await screen.findByRole("heading", { name: "Estrutura do Drive" })).toBeInTheDocument();
    const nav = await screen.findByRole("navigation", { name: "Caminho no Drive" });
    expect(within(nav).getByText("50 lista auxiliar")).toHaveAttribute("aria-current", "location");
    expect(await screen.findByText("lista.txt")).toBeInTheDocument();
  });

  it("não oferece edição, exclusão nem reprodução", async () => {
    await openReview();
    await screen.findByText("6 itens pendentes");
    const main = document.querySelector("main")!;
    const actions = within(main).queryAllByRole("button").map((b) => b.textContent ?? "");
    expect(actions.filter((t) => /corrigir|confirmar|editar|excluir|apagar|mover|renomear|aceitar|ignorar|reproduzir|assistir/i.test(t))).toEqual([]);
    // os únicos links da página levam à estrutura original (somente leitura)
    const links = within(main).getAllByRole("link").map((a) => a.textContent);
    expect(new Set(links)).toEqual(new Set(["Ver na estrutura do Drive"]));
  });

  it("estado vazio sem alertas artificiais", async () => {
    synced({ pending: "none" });
    await openReview();
    expect(await screen.findByText("Tudo classificado.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    expect(screen.queryByText(/Confiança/)).not.toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Principal" });
    expect(within(nav).queryByLabelText(/pendentes/)).not.toBeInTheDocument();
  });

  it("trata erro com nova tentativa", async () => {
    synced({ pending: "error" });
    await openReview();
    expect(await screen.findByText("Falha simulada ao ler as pendências.")).toBeInTheDocument();
    mockControl.state.pending = "mock";
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("6 itens pendentes")).toBeInTheDocument();
  });
});
