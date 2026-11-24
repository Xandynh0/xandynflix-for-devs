import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

// Cada teste começa na rota inicial e com o DOM limpo.
beforeEach(() => {
  window.location.hash = "#/";
});
afterEach(() => cleanup());
