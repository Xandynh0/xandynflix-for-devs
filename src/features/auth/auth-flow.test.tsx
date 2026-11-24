// Fluxo completo da interface contra o backend simulado (ipc-mock):
// tela de conexão → cancelar → conectar → início → configurações → cache → desconectar.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../../app/App";

describe("fluxo de autenticação e configurações", () => {
  it("conecta, ajusta o cache e desconecta sem expor tokens", async () => {
    render(<App />);

    // Desconectado → tela de conexão
    const connect = await screen.findByRole("button", { name: "Conectar com Google" });

    // Cancelar o login volta ao botão, sem mensagem de erro
    fireEvent.click(connect);
    expect(await screen.findByText("Aguardando o navegador…")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(await screen.findByRole("button", { name: "Conectar com Google" })).toBeInTheDocument();
    expect(screen.queryByText(/cancelado/i)).not.toBeInTheDocument();

    // Login concluído → início do app
    fireEvent.click(screen.getByRole("button", { name: "Conectar com Google" }));
    expect(await screen.findByText("Escolha a pasta da sua biblioteca.", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText("Olá, Conta")).toBeInTheDocument();

    // Configurações: conta e cache
    fireEvent.click(within(screen.getByRole("navigation", { name: "Principal" })).getByRole("link", { name: "Configurações" }));
    expect(await screen.findByText("demo@exemplo.com")).toBeInTheDocument();
    const select = await screen.findByRole("combobox");
    await screen.findByText(/de 2 GB/);
    fireEvent.change(select, { target: { value: String(5 * 1024 ** 3) } });
    expect(await screen.findByText(/de 5 GB/)).toBeInTheDocument();

    const clear = screen.getByRole("button", { name: "Limpar cache" });
    fireEvent.click(clear);
    expect(await screen.findByText(/^0 B de 5 GB/)).toBeInTheDocument();

    // Nenhum dado sensível chega ao DOM
    expect(document.body.innerHTML).not.toMatch(/ya29\.|refresh_token|client_secret|access_token/i);

    // Desconectar exige confirmação
    fireEvent.click(screen.getByRole("button", { name: "Desconectar" }));
    const confirm = await screen.findByRole("button", { name: "Confirmar desconexão" });
    expect(within(confirm.parentElement!).getByRole("button", { name: "Cancelar" })).toBeInTheDocument();
    fireEvent.click(confirm);
    expect(await screen.findByRole("button", { name: "Conectar com Google" })).toBeInTheDocument();
  }, 15000);
});
