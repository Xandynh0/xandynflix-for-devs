// Telas secundárias (Etapa 5.8): estados padronizados (vazio/erro) e cabeçalhos — sem mudar fluxos.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { mockControl } from "../../lib/ipc-mock";

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };
const synced = () => mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString() });

describe("telas secundárias: estados padronizados", () => {
  it("Estrutura do Drive: pasta inexistente mostra erro com “Tentar novamente” e o caminho de volta", async () => {
    synced();
    window.location.hash = "#/estrutura?pasta=nao-existe";
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Estrutura do Drive" })).toBeInTheDocument();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Pasta não encontrada no espelho local.");
    expect(within(alert).getByRole("button", { name: "Tentar novamente" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Voltar à biblioteca" })).toHaveAttribute("href", "#/");
  });

  it("seletor de pasta: pasta sem subpastas mostra estado vazio e ainda permite usá-la", async () => {
    mockControl.reset({ signedIn: true });
    window.location.hash = "#/";
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Escolher pasta no Drive" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(await dialog.findByRole("button", { name: "Fotos" }));
    expect(await dialog.findByText("Nenhuma subpasta aqui.")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Usar esta pasta" })).toBeEnabled();
    expect(dialog.getByRole("button", { name: "Fechar" })).toBeInTheDocument();
  });

  it("Configurações: título da página e seções com cabeçalho; status da conta em texto", async () => {
    synced();
    window.location.hash = "#/configuracoes";
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Configurações" })).toBeInTheDocument();
    const sections = (await screen.findAllByRole("heading", { level: 2 })).map((h) => h.textContent);
    expect(sections).toEqual(["Conta Google", "Biblioteca", "Armazenamento", "Sobre"]);
    expect(within(document.querySelector("main")!).getByText("Conectado")).toBeInTheDocument(); // a barra lateral também mostra
  });

  beforeEach(() => {
    window.location.hash = "#/";
  });
});
