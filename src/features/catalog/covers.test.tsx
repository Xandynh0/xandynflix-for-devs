// Capa provisória (Etapa 5.4): todo curso do catálogo exibe a mesma imagem, sem exceção.
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { mockControl } from "../../lib/ipc-mock";
import { expectDecorativeCover } from "../../test/cover-check";
import { coverFor, firstAsset, PROVISIONAL_COVER } from "./covers";

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };

describe("capa provisória dos cursos", () => {
  beforeEach(() => mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString() }));

  it("a resolução é central e devolve a mesma imagem para qualquer curso", () => {
    expect(coverFor({ driveId: "a" })).toBe(PROVISIONAL_COVER);
    expect(coverFor({ driveId: "b" })).toBe(PROVISIONAL_COVER);
    // A imagem é opcional (fora do git): presente → URL do arquivo; ausente → null (bloco neutro).
    if (PROVISIONAL_COVER.src !== null) expect(PROVISIONAL_COVER.src).toMatch(/capa-provisoria/);
    expect(firstAsset({})).toBeNull();
    expect(firstAsset({ "../../../assets/capa-provisoria.jpg": "/assets/capa.jpg" })).toBe("/assets/capa.jpg");
  });

  it("cada card da biblioteca tem a capa, decorativa e igual às demais", async () => {
    render(<App />);
    await screen.findByText("4 cursos");
    const list = screen.getByRole("region", { name: "Cursos" });
    const links = await within(list).findAllByRole("link");
    expect(links).toHaveLength(4);
    for (const a of links) {
      expectDecorativeCover(a.querySelector("[data-course-cover]"), `capa do card ${a.textContent}`);
    }
    // A imagem não altera o nome acessível do link (continua sendo o título do curso).
    expect(within(list).getByRole("link", { name: /Curso Aurora/ })).toBeInTheDocument();
  });
});
