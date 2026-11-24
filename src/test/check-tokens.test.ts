import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const run = (...paths: string[]) => {
  try {
    execFileSync(process.execPath, ["scripts/check-design-tokens.mjs", ...paths], { encoding: "utf8", stdio: "pipe" });
    return { ok: true, out: "" };
  } catch (e) {
    const err = e as { stderr: string };
    return { ok: false, out: err.stderr };
  }
};

describe("verificador de design tokens", () => {
  it("detecta cores fixas (hex, rgb, arbitrárias e paleta padrão)", () => {
    const r = run("src/test/fixtures");
    expect(r.ok).toBe(false);
    expect(r.out).toContain("paleta padrão");
    expect(r.out).toContain("cor arbitrária");
    expect(r.out).toContain('"#abcdef"');
    expect(r.out).toContain("função de cor");
  });
  it("o código do app está limpo (modo padrão ignora fixtures)", () => {
    const r = run();
    expect(r.ok, r.out).toBe(true);
  });
});
