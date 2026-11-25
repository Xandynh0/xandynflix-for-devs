// Verificação comum das capas nos testes: a imagem provisória é de terceiros e fica fora do git, então
// a capa pode ser a imagem (arquivo presente) ou o bloco neutro (clone limpo). As duas formas são
// decorativas e ocupam o mesmo lugar.
import { expect } from "vitest";
import { PROVISIONAL_COVER } from "../features/catalog/covers";

export function expectDecorativeCover(el: Element | null, what = "capa") {
  expect(el, `${what} ausente`).not.toBeNull();
  if (PROVISIONAL_COVER.src) {
    expect(el!.tagName).toBe("IMG");
    expect(el!.getAttribute("src")).toBe(PROVISIONAL_COVER.src);
    expect(el!.getAttribute("alt")).toBe(""); // o título já é texto
  } else {
    expect(el!.hasAttribute("data-cover-fallback")).toBe(true);
    expect(el!.getAttribute("aria-hidden") ?? "true").toBe("true");
  }
}
