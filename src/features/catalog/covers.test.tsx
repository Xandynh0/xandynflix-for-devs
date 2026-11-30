// Capas dos cursos (Etapa 6.5): código por número + ordinal (XF-031B), capa definitiva quando o
// arquivo existe, provisória só na transição (nenhuma definitiva), senão bloco neutro.
// Também protege a pasta pública `src/covers/`: só nomes por código, formatos e tamanho permitidos.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { mockControl } from "../../lib/ipc-mock";
import { expectDecorativeCover } from "../../test/cover-check";
import { COVER_FILE, coverCode, coverFor, DEFINITIVE_COVERS, firstAsset, indexCovers, NEUTRAL_COVER, PROVISIONAL_COVER, resolveCover, type Cover } from "./covers";

const course = (number: string | null, ordinal = 1) => ({ driveId: `d-${number}-${ordinal}`, number, ordinal });
const PROV: Cover = { src: "/prov.jpg", position: "50% 38%", heroPosition: "50% 32%", code: null };

describe("código da capa", () => {
  it("número com 3 dígitos; o 2º curso com o mesmo número ganha 'b'", () => {
    expect(coverCode(course("1"))).toBe("xf-001");
    expect(coverCode(course("01"))).toBe("xf-001");
    expect(coverCode(course("31"))).toBe("xf-031");
    expect(coverCode(course("31", 2))).toBe("xf-031b");
    expect(coverCode(course("31", 3))).toBe("xf-031c");
    expect(coverCode(course("80"))).toBe("xf-080");
    expect(coverCode(course("81"))).toBe("xf-081");
    expect(coverCode(course("124"))).toBe("xf-124");
    expect(coverCode({ number: "7" })).toBe("xf-007"); // ordinal ausente = 1
  });

  it("sem número válido não há código", () => {
    for (const n of [null, "", "0", "abc", "3.1", "1000", " 12a"]) expect(coverCode(course(n))).toBeNull();
    expect(coverCode(course("5", 99))).toBeNull();
  });
});

describe("índice dos arquivos de capa", () => {
  it("aceita só nomes por código (maiúsculas ou minúsculas) e ignora o resto", () => {
    const idx = indexCovers({
      "../../covers/xf-001.webp": "/a.webp",
      "../../covers/XF-031B.webp": "/b.webp",
      "../../covers/xf-010.png": "/c.png",
      "../../covers/curso-java.webp": "/x.webp",
      "../../covers/xf-1.webp": "/y.webp",
      "../../covers/xf-002.gif": "/z.gif",
    });
    expect([...idx.entries()]).toEqual([
      ["xf-001", "/a.webp"],
      ["xf-031b", "/b.webp"],
      ["xf-010", "/c.png"],
    ]);
    expect(firstAsset({})).toBeNull();
  });
});

describe("resolução da capa", () => {
  const defs = new Map([
    ["xf-001", "/xf-001.webp"],
    ["xf-031b", "/xf-031b.webp"],
  ]);

  it("capa definitiva quando o arquivo do curso existe (com o enquadramento padrão)", () => {
    expect(resolveCover(course("1"), defs, PROV)).toEqual({ src: "/xf-001.webp", position: "50% 40%", heroPosition: "50% 35%", code: "xf-001" });
    expect(resolveCover(course("31", 2), defs, PROV).src).toBe("/xf-031b.webp");
  });

  it("com capas definitivas, curso sem arquivo → bloco neutro (nunca a capa de outro curso)", () => {
    expect(resolveCover(course("31"), defs, PROV)).toBe(NEUTRAL_COVER); // o 1º "31" não usa a do 31B
    expect(resolveCover(course("2"), defs, PROV)).toBe(NEUTRAL_COVER);
    expect(resolveCover(course(null), defs, PROV)).toBe(NEUTRAL_COVER);
  });

  it("transição: sem NENHUMA capa definitiva, usa a provisória local; sem ela, bloco neutro", () => {
    expect(resolveCover(course("1"), new Map(), PROV)).toBe(PROV);
    expect(resolveCover(course("1"), new Map(), { ...PROV, src: null })).toBe(NEUTRAL_COVER);
  });

  it("o app usa a regra com os arquivos reais da pasta", () => {
    const c = course("1");
    expect(coverFor(c)).toEqual(resolveCover(c, DEFINITIVE_COVERS, PROVISIONAL_COVER));
  });
});

/** Maior número de curso do acervo inventariado (125 cursos: 1–124 e o 31B). */
const CATALOG_MAX = 124;

describe("pasta pública src/covers (vai para o repositório)", () => {
  const dir = join(process.cwd(), "src", "covers");
  const files = readdirSync(dir).filter((f) => f !== "README.md");

  it("só arquivos de capa nomeados pelo código, em formato permitido e até 400 KB", () => {
    for (const f of files) {
      expect(f, `nome fora do padrão (use só o código, ex.: xf-001.webp): ${f}`).toMatch(COVER_FILE);
      expect(f, `use minúsculas no nome: ${f}`).toBe(f.toLowerCase());
      expect(statSync(join(dir, f)).size, `${f} acima de 400 KB`).toBeLessThanOrEqual(400 * 1024);
    }
  });

  it("códigos dentro do catálogo (001–124 e 031b), sem duplicata de formato", () => {
    const codes = files.map((f) => f.replace(/\.[^.]+$/, ""));
    expect(new Set(codes).size, "mesma capa em dois formatos").toBe(codes.length);
    const valid = new Set([...Array.from({ length: CATALOG_MAX }, (_, i) => `xf-${String(i + 1).padStart(3, "0")}`), "xf-031b"]);
    for (const c of codes) expect(valid.has(c), `código desconhecido: ${c}`).toBe(true);
  });
});

const root = { id: 1, driveId: "lib", name: "Backup de cursos", active: true, available: true, addedAt: "2026-01-01T00:00:00Z" };

describe("capas na biblioteca", () => {
  beforeEach(() => mockControl.reset({ signedIn: true, roots: [root], synced: new Set([1]), lastSuccessAt: new Date().toISOString() }));

  it("cada card tem a capa resolvida para o seu curso, decorativa", async () => {
    render(<App />);
    await screen.findByText("4 cursos");
    const list = screen.getByRole("region", { name: "Cursos" });
    const links = await within(list).findAllByRole("link");
    expect(links).toHaveLength(4);
    const numbers = ["1", "2", "10", null];
    links.forEach((a, i) => expectDecorativeCover(a.querySelector("[data-course-cover]"), `capa do card ${a.textContent}`, course(numbers[i])));
    // A imagem não altera o nome acessível do link (continua sendo o título do curso).
    expect(within(list).getByRole("link", { name: /Curso Aurora/ })).toBeInTheDocument();
  });
});
