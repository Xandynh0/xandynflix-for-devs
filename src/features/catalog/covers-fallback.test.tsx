// Sem a imagem provisória (clone limpo: `assets/` fica fora do git), a capa vira um bloco neutro.
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./covers", () => {
  const cover = { src: null, position: "50% 50%", heroPosition: "50% 50%", code: null };
  return { PROVISIONAL_COVER: cover, NEUTRAL_COVER: cover, coverFor: () => cover, firstAsset: () => null };
});

import { CourseCover } from "./CourseCover";

describe("capa sem imagem disponível", () => {
  it("renderiza o bloco neutro decorativo, sem <img> quebrada", () => {
    const { container } = render(<CourseCover course={{ driveId: "x", number: "1", ordinal: 1 }} />);
    expect(container.querySelector("img")).toBeNull();
    const block = container.querySelector("[data-course-cover]")!;
    expect(block).toHaveAttribute("data-cover-fallback");
    expect(block).toHaveAttribute("aria-hidden", "true");
    expect(block).toHaveClass("bg-surface-raised"); // cor de token, nenhuma cor nova
  });

  it("no modo `fill` (cabeçalho do curso) também", () => {
    const { container } = render(<CourseCover course={{ driveId: "x", number: "1", ordinal: 1 }} fill />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[data-cover-fallback]")).not.toBeNull();
  });
});
