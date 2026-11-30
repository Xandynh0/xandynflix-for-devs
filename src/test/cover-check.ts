// Verificação comum das capas nos testes: a capa pode ser uma imagem (definitiva ou, na transição,
// a provisória local fora do git) ou o bloco neutro (clone limpo). As duas formas são decorativas
// e ocupam o mesmo lugar. Quando o curso é informado, confere que a capa é a resolvida para ele.
import { expect } from "vitest";
import { coverFor, type CoverCourse } from "../features/catalog/covers";

export function expectDecorativeCover(el: Element | null, what = "capa", course?: CoverCourse) {
  expect(el, `${what} ausente`).not.toBeNull();
  const expected = course ? coverFor(course) : null;
  if (el!.tagName === "IMG") {
    expect(el!.getAttribute("alt")).toBe(""); // o título já é texto
    expect(el!.getAttribute("src")).toBeTruthy();
    if (expected) expect(el!.getAttribute("src")).toBe(expected.src);
  } else {
    expect(el!.hasAttribute("data-cover-fallback"), `${what}: nem imagem nem bloco neutro`).toBe(true);
    expect(el!.getAttribute("aria-hidden") ?? "true").toBe("true");
    if (expected) expect(expected.src).toBeNull();
  }
}
