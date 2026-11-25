import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

// Imita o Chromium do WebView2: métodos de rolagem devolvem Promise (o jsdom não os implementa).
// Assim, um efeito que retorne o resultado de scrollTo() quebra também nos testes.
Element.prototype.scrollTo = function () {
  return Promise.resolve() as unknown as void;
};

// Cada teste começa na rota inicial e com o DOM limpo.
beforeEach(() => {
  window.location.hash = "#/";
});
afterEach(() => cleanup());
