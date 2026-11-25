// Fluxos da biblioteca contra o backend simulado (ipc-mock).
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { mockControl } from "../../lib/ipc-mock";

async function chooseFolder(name: string) {
  const dialog = await screen.findByRole("dialog");
  const pick = within(dialog);
  expect(pick.getByRole("button", { name: "Usar esta pasta" })).toBeDisabled(); // raiz do Meu Drive
  fireEvent.click(await pick.findByRole("button", { name: name }));
  await pick.findByText("Pasta atual:", { exact: false });
  fireEvent.click(pick.getByRole("button", { name: "Usar esta pasta" }));
  expect(await pick.findByText(`Usar “${name}” como biblioteca?`)).toBeInTheDocument();
  expect(pick.getByText(/nada será alterado/)).toBeInTheDocument();
  return pick;
}

describe("biblioteca: seleção da pasta e sincronização", () => {
  beforeEach(() => mockControl.reset({ signedIn: true }));

  it("escolhe a pasta, sincroniza e mostra pastas com vídeos", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Escolher pasta no Drive" }));
    const pick = await chooseFolder("Backup de cursos");
    fireEvent.click(pick.getByRole("button", { name: "Usar e sincronizar" }));

    // progresso ao vivo, depois resultado
    expect(await screen.findByText(/Lendo as pastas do Drive|Preparando/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeInTheDocument();
    expect(await screen.findByText(/Sincronização concluída/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText(/170 adicionados/)).toBeInTheDocument();

    // após a sincronização, o catálogo de cursos (títulos limpos, sem o número no título)
    expect(await screen.findByRole("link", { name: /Curso Órbita Baixa/ })).toBeInTheDocument();
    expect(screen.getByText("4 cursos")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Backup de cursos" })).toBeInTheDocument();

    // sincronização rápida: nenhuma alteração
    fireEvent.click(screen.getByRole("button", { name: "Sincronizar agora" }));
    expect(await screen.findByText("Nenhuma alteração desde a última sincronização.", {}, { timeout: 4000 })).toBeInTheDocument();

    // histórico nas configurações
    fireEvent.click(within(screen.getByRole("navigation", { name: "Principal" })).getByRole("link", { name: "Configurações" }));
    const rows = await screen.findAllByText("Concluída");
    expect(rows.length).toBe(2);
    expect(screen.getByText("Completa")).toBeInTheDocument();
    expect(screen.getByText("Rápida")).toBeInTheDocument();
  }, 15000);

  it("cancelar mantém o catálogo e informa o usuário", async () => {
    mockControl.reset({ signedIn: true, syncDurationMs: 4000 });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Escolher pasta no Drive" }));
    const pick = await chooseFolder("Backup de cursos");
    fireEvent.click(pick.getByRole("button", { name: "Usar e sincronizar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar" }));
    expect(await screen.findByText("Sincronização cancelada.")).toBeInTheDocument();
    expect(screen.getByText(/O catálogo anterior foi mantido/)).toBeInTheDocument();
    expect(mockControl.state.running).toBeNull();
  }, 15000);

  it("erro mostra a mensagem e permite tentar novamente", async () => {
    mockControl.reset({ signedIn: true, failNextSync: { code: "drive", message: "Falha ao acessar o Google Drive: rede indisponível" } });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Escolher pasta no Drive" }));
    const pick = await chooseFolder("Backup de cursos");
    fireEvent.click(pick.getByRole("button", { name: "Usar e sincronizar" }));
    expect(await screen.findByText("A sincronização não foi concluída.", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText(/rede indisponível/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText(/Sincronização concluída/, {}, { timeout: 4000 })).toBeInTheDocument();
  }, 15000);

  it("trocar de pasta avisa que a biblioteca anterior é preservada", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Escolher pasta no Drive" }));
    fireEvent.click((await chooseFolder("Backup de cursos")).getByRole("button", { name: "Usar e sincronizar" }));
    await screen.findByText(/Sincronização concluída/, {}, { timeout: 4000 });
    fireEvent.click(screen.getByRole("button", { name: "Trocar pasta" }));
    const pick = await chooseFolder("Fotos");
    expect(pick.getByText(/“Backup de cursos” será desativada; os dados dela ficam guardados/)).toBeInTheDocument();
    fireEvent.click(pick.getByRole("button", { name: "Voltar" }));
    fireEvent.click(pick.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockControl.state.roots.filter((r) => r.active).map((r) => r.name)).toEqual(["Backup de cursos"]);
  }, 15000);
});
