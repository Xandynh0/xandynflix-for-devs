import { describe, expect, it } from "vitest";
import { formatBytes, initials, percent } from "./format";

describe("formatBytes", () => {
  it("formata em base 1024 com vírgula decimal", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatBytes(2 * 1024 ** 3)).toBe("2 GB");
    expect(formatBytes(0.35 * 1024 ** 3)).toBe("358,4 MB");
  });
  it("trata entradas inválidas", () => {
    expect(formatBytes(-1)).toBe("0 B");
    expect(formatBytes(Number.NaN)).toBe("0 B");
  });
});

describe("initials", () => {
  it("usa primeiro e último nome, ignorando partículas", () => {
    expect(initials("Maria da Silva")).toBe("MS");
    expect(initials("Ana")).toBe("A");
    expect(initials(null, "zeca@x.com")).toBe("Z");
    expect(initials(null, null)).toBe("?");
  });
});

describe("percent", () => {
  it("limita entre 0 e 100", () => {
    expect(percent(5, 10)).toBe(50);
    expect(percent(20, 10)).toBe(100);
    expect(percent(1, 0)).toBe(0);
  });
});
