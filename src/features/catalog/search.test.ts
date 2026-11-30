import { describe, expect, it } from "vitest";
import type { CourseCard } from "../../lib/ipc";
import { filterAndSort, fold, matchesDuration } from "./search";

const H = 3_600_000;
const c = (driveId: string, title: string, number: string | null, h: number, position: number): CourseCard => ({
  driveId,
  title,
  number,
  position,
  collection: null,
  declaredHours: null,
  modules: 1,
  lessons: 1,
  materials: 0,
  durationMs: h * H,
  lessonsWithoutDuration: 0,
  ordinal: 1,
});
const list = [
  c("a", "Curso Zênite", "10", 12, 3),
  c("b", "Curso Órbita Baixa", "2", 6, 2),
  c("c", "curso aurora", "1", 3, 1),
  c("d", "Curso sem número", null, 0, 4),
];

describe("busca e ordenação do catálogo", () => {
  it("ignora acentos e maiúsculas, exige todas as palavras", () => {
    expect(fold("  ÓRBITA Baixa ")).toBe("orbita baixa");
    expect(filterAndSort(list, "orbita", "numero", "todos").map((x) => x.driveId)).toEqual(["b"]);
    expect(filterAndSort(list, "ZENITE", "numero", "todos").map((x) => x.driveId)).toEqual(["a"]);
    expect(filterAndSort(list, "curso baixa", "numero", "todos").map((x) => x.driveId)).toEqual(["b"]);
    expect(filterAndSort(list, "10", "numero", "todos").map((x) => x.driveId), "busca também pelo número").toEqual(["a"]);
    expect(filterAndSort(list, "inexistente", "numero", "todos")).toEqual([]);
  });

  it("ordena por número natural (2 < 10), nome e duração", () => {
    expect(filterAndSort(list, "", "numero", "todos").map((x) => x.number)).toEqual(["1", "2", "10", null]);
    expect(filterAndSort(list, "", "nome", "todos").map((x) => x.driveId)).toEqual(["c", "b", "d", "a"]);
    expect(filterAndSort(list, "", "duracao", "todos").map((x) => x.driveId)).toEqual(["a", "b", "c", "d"]);
  });

  it("filtra por duração sem inventar duração desconhecida", () => {
    expect(matchesDuration(0, "curtos")).toBe(false);
    expect(filterAndSort(list, "", "numero", "curtos").map((x) => x.driveId)).toEqual(["c"]);
    expect(filterAndSort(list, "", "numero", "medios").map((x) => x.driveId)).toEqual(["b"]);
    expect(filterAndSort(list, "", "numero", "longos").map((x) => x.driveId)).toEqual(["a"]);
  });

  it("não altera a lista original", () => {
    const copy = [...list];
    filterAndSort(list, "", "nome", "todos");
    expect(list).toEqual(copy);
  });
});
