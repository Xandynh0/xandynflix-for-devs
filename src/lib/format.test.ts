import { describe, expect, it } from "vitest";
import { formatBytes, formatClock, initials, percent } from "./format";
import { sanitizePlayerPrefs } from "./ipc";

describe("formatBytes", () => {
  it("formata em unidades decimais com vírgula", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1500)).toBe("1,5 KB");
    expect(formatBytes(2e9)).toBe("2 GB");
    expect(formatBytes(80_408_335_144)).toBe("80,4 GB");
    expect(formatBytes(375_800_000)).toBe("375,8 MB");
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

import { formatDuration, formatRelative, formatSeconds } from "./format";

describe("formatDuration / formatRelative / formatSeconds", () => {
  it("formata durações", () => {
    expect(formatDuration(0)).toBe("0 min");
    expect(formatDuration(30_000)).toBe("< 1 min");
    expect(formatDuration(45 * 60_000)).toBe("45 min");
    expect(formatDuration(3_600_000)).toBe("1 h");
    expect(formatDuration(239.2 * 3_600_000)).toBe("239 h 12 min");
  });
  it("formata tempo relativo", () => {
    const now = Date.parse("2026-11-24T12:00:00Z");
    expect(formatRelative(null, now)).toBe("nunca");
    expect(formatRelative("2026-11-24T11:59:50Z", now)).toBe("agora mesmo");
    expect(formatRelative("2026-11-24T11:55:00Z", now)).toBe("há 5 min");
    expect(formatRelative("2026-11-24T09:00:00Z", now)).toBe("há 3 h");
    expect(formatRelative("2026-11-22T12:00:00Z", now)).toBe("há 2 dias");
  });
  it("formata segundos", () => {
    expect(formatSeconds(3900)).toBe("3,9 s");
  });
});

describe("formatClock (player)", () => {
  it("minutos e horas", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(5.9)).toBe("0:05");
    expect(formatClock(754)).toBe("12:34");
    expect(formatClock(3723)).toBe("1:02:03");
    expect(formatClock(NaN)).toBe("0:00");
    expect(formatClock(-3)).toBe("0:00");
  });
});

describe("sanitizePlayerPrefs", () => {
  it("aceita valores válidos e troca inválidos pelo padrão", () => {
    expect(sanitizePlayerPrefs({ volume: 0.4, muted: true, rate: 1.75 })).toEqual({ volume: 0.4, muted: true, rate: 1.75 });
    expect(sanitizePlayerPrefs({ volume: 1.2, muted: "x", rate: 1.1 })).toEqual({ volume: 1, muted: false, rate: 1 });
    expect(sanitizePlayerPrefs({ volume: -1, muted: false, rate: 0.5 })).toEqual({ volume: 1, muted: false, rate: 0.5 });
    expect(sanitizePlayerPrefs(null)).toEqual({ volume: 1, muted: false, rate: 1 });
    expect(sanitizePlayerPrefs("lixo")).toEqual({ volume: 1, muted: false, rate: 1 });
  });
});
