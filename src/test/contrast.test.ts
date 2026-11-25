// Contraste dos pares de cores REALMENTE usados na interface, lidos de src/styles/tokens.css.
// Critérios WCAG 2.2 (nível AA):
//   - texto normal ............................ ≥ 4,5:1 (1.4.3)
//   - texto grande (≥ 24 px, ou ≥ 18,66 px negrito) ≥ 3:1   (1.4.3)
//   - elementos de interface e gráficos ....... ≥ 3:1   (1.4.11: foco, trilho/progresso, bordas de campos)
// Cores com transparência (…-soft, scrim, opacidade do Tailwind) são compostas sobre o fundo real
// em que aparecem. Fundos do vídeo são desconhecidos: testamos o pior caso (preto e branco).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type RGBA = [number, number, number, number];

const tokens = (() => {
  const css = readFileSync("src/styles/tokens.css", "utf8");
  const map = new Map<string, string>();
  for (const m of css.matchAll(/--xf-color-([\w-]+):\s*(#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?)\s*;/g)) map.set(m[1], m[2]);
  return map;
})();

const hex = (h: string): RGBA => {
  const n = h.replace("#", "");
  const a = n.length === 8 ? parseInt(n.slice(6, 8), 16) / 255 : 1;
  return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16), a];
};
const WHITE: RGBA = [255, 255, 255, 1];

/** Cor de um token, com opacidade extra opcional (equivalente a `bg-fg/20` do Tailwind). */
const t = (name: string, alpha = 1): RGBA => {
  const v = tokens.get(name);
  if (!v) throw new Error(`token --xf-color-${name} ausente ou fora do formato hexadecimal`);
  const c = hex(v);
  return [c[0], c[1], c[2], c[3] * alpha];
};

/** Compõe camadas de baixo para cima (a primeira deve ser opaca). */
const stack = (...layers: RGBA[]): RGBA =>
  layers.reduce((bg, fg) => {
    const a = fg[3];
    return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
  });

const lum = ([r, g, b]: RGBA) => {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
};
export const ratio = (fg: RGBA, bg: RGBA) => {
  const top = stack(bg, fg); // texto/ícone com transparência sobre o próprio fundo
  const [a, b] = [lum(top), lum(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
};

type Kind = "texto" | "texto grande" | "interface";
const MIN: Record<Kind, number> = { texto: 4.5, "texto grande": 3, interface: 3 };
type Pair = { kind: Kind; fg: RGBA; bg: RGBA; where: string };

const canvas = t("canvas");
const surface = stack(canvas, t("surface"));
const raised = stack(canvas, t("surface-raised"));
const hover = stack(canvas, t("surface-hover"));
const sidebar = surface; // barra lateral: bg-surface sólido (5.3)
const scrimOnBlack = stack(t("video-bg"), t("scrim"));
const scrimOnWhite = stack(WHITE, t("scrim"));
const accentSoftOnSurface = stack(surface, t("accent-soft"));
const accentSoftOnCanvas = stack(canvas, t("accent-soft"));
const warnSoftOnCanvas = stack(canvas, t("warning-soft"));
const dangerSoftOnCanvas = stack(canvas, t("danger-soft"));
const dangerSoftOnSurface = stack(surface, t("danger-soft"));
const track = stack(t("video-bg"), t("fg", 0.2)); // trilho do player (bg-fg/20) sobre o scrim/vídeo escuro

const PAIRS: Pair[] = [
  // Texto sobre as superfícies
  ...(["fg", "fg-muted", "fg-subtle"] as const).flatMap((c) =>
    (
      [
        ["fundo", canvas],
        ["painel", surface],
        ["painel elevado", raised],
        ["painel em foco/hover", hover],
        ["barra lateral", sidebar],
      ] as const
    ).map(([n, bg]) => ({ kind: "texto" as Kind, fg: t(c), bg, where: `${c} sobre ${n}` })),
  ),
  // Botão principal (azul) e destaques (amarelo)
  { kind: "texto", fg: t("brand-fg"), bg: t("brand"), where: "texto do botão principal (azul)" },
  { kind: "texto", fg: t("brand-fg"), bg: t("brand-hover"), where: "texto do botão principal em hover" },
  { kind: "texto", fg: t("accent-fg"), bg: t("accent"), where: "texto sobre amarelo" },
  { kind: "texto", fg: t("accent-fg"), bg: t("accent-hover"), where: "texto sobre amarelo em hover" },
  { kind: "texto", fg: t("accent"), bg: canvas, where: "amarelo como texto sobre o fundo" },
  { kind: "texto", fg: t("accent"), bg: t("brand"), where: "detalhe amarelo sobre bloco azul" },
  { kind: "texto", fg: t("fg"), bg: t("brand"), where: "creme sobre bloco azul (faixas, hero)" },
  { kind: "texto", fg: t("accent"), bg: raised, where: "amarelo como texto no menu de velocidade" },
  { kind: "texto", fg: t("accent"), bg: accentSoftOnSurface, where: "“Aula atual” na lista do player" },
  { kind: "texto", fg: t("fg"), bg: accentSoftOnSurface, where: "título da aula atual na lista do player" },
  { kind: "texto", fg: t("fg-subtle"), bg: accentSoftOnSurface, where: "número da aula atual na lista do player" },
  { kind: "texto", fg: t("brand-fg"), bg: t("brand"), where: "iniciais da conta (bloco azul na barra lateral)" },
  { kind: "texto", fg: t("fg"), bg: accentSoftOnCanvas, where: "texto selecionado" },
  // Estados
  { kind: "texto", fg: t("warning"), bg: warnSoftOnCanvas, where: "aviso laranja em linha" },
  { kind: "texto", fg: t("canvas"), bg: t("warning"), where: "faixa “sem conexão” (laranja sólido, texto marinho)" },
  { kind: "texto", fg: t("warning"), bg: canvas, where: "botão da faixa offline em hover / contador no item ativo" },
  { kind: "texto", fg: t("warning"), bg: surface, where: "contador de pendências (barra lateral)" },
  { kind: "texto", fg: t("warning"), bg: surface, where: "texto de aviso em painel" },
  { kind: "texto", fg: t("danger"), bg: dangerSoftOnCanvas, where: "aviso de erro" },
  { kind: "texto", fg: t("danger"), bg: dangerSoftOnSurface, where: "botão de perigo" },
  { kind: "texto", fg: t("fg-muted"), bg: dangerSoftOnCanvas, where: "detalhe do erro de sincronização" },
  { kind: "texto", fg: t("danger"), bg: surface, where: "status “Falhou” no histórico" },
  { kind: "texto", fg: t("success"), bg: surface, where: "status “Conectado”/“Concluída”" },
  // Player: sobreposições sobre o vídeo (pior caso: vídeo preto ou branco)
  { kind: "texto", fg: t("fg"), bg: scrimOnBlack, where: "texto do player sobre vídeo escuro" },
  { kind: "texto", fg: t("fg"), bg: scrimOnWhite, where: "texto do player sobre vídeo claro" },
  { kind: "texto", fg: t("fg-muted"), bg: scrimOnBlack, where: "tempo/legenda do player sobre vídeo escuro" },
  { kind: "texto", fg: t("fg-muted"), bg: scrimOnWhite, where: "tempo/legenda do player sobre vídeo claro" },
  // Texto grande
  { kind: "texto grande", fg: t("fg-muted"), bg: canvas, where: "subtítulo grande (tela de entrada)" },
  { kind: "texto grande", fg: t("fg-subtle"), bg: canvas, where: "números grandes da biblioteca" },
  // Elementos de interface
  { kind: "interface", fg: t("focus"), bg: canvas, where: "anel de foco sobre o fundo" },
  { kind: "interface", fg: t("focus"), bg: surface, where: "anel de foco sobre painel" },
  { kind: "interface", fg: t("focus"), bg: t("brand"), where: "anel de foco junto ao botão azul" },
  { kind: "interface", fg: t("border-strong"), bg: canvas, where: "borda de campo de formulário sobre o fundo" },
  { kind: "interface", fg: t("border-strong"), bg: surface, where: "borda de campo de formulário sobre painel" },
  { kind: "interface", fg: t("accent"), bg: track, where: "progresso do vídeo sobre o trilho" },
  { kind: "interface", fg: t("accent"), bg: scrimOnWhite, where: "progresso do vídeo sobre vídeo claro" },
  { kind: "interface", fg: t("success"), bg: track, where: "marcas de cache sobre o trilho" },
  { kind: "interface", fg: t("fg"), bg: scrimOnWhite, where: "ícones dos controles sobre vídeo claro" },
  { kind: "interface", fg: t("accent"), bg: raised, where: "barra de uso do cache" },
  { kind: "interface", fg: t("accent"), bg: surface, where: "marcador amarelo do item atual" },
  { kind: "interface", fg: t("accent"), bg: canvas, where: "barra amarela do item ativo da navegação" },
  { kind: "interface", fg: t("canvas"), bg: t("warning"), where: "contorno do botão da faixa offline" },
];

const fmt = (n: number) => n.toFixed(2).replace(".", ",");

describe("contraste dos design tokens (WCAG 2.2 AA)", () => {
  it("todos os pares usados atingem o mínimo do seu tipo", () => {
    const rows = PAIRS.map((p) => ({ ...p, r: ratio(p.fg, p.bg) }));
    const table = rows
      .map((p) => `${p.r >= MIN[p.kind] ? "✔" : "✖"} ${fmt(p.r).padStart(6)}:1  ≥ ${fmt(MIN[p.kind])}  ${p.kind.padEnd(12)}  ${p.where}`)
      .join("\n");
    if (process.env.XF_CONTRAST_REPORT) console.info(`\n${table}\n`);
    const fails = rows.filter((p) => p.r < MIN[p.kind]);
    expect(fails.map((p) => `${p.where}: ${fmt(p.r)}:1 (${p.kind}, mínimo ${fmt(MIN[p.kind])})`)).toEqual([]);
  });

  it("as quatro cores oficiais estão nos tokens com os valores exatos", () => {
    expect(tokens.get("canvas")?.toLowerCase()).toBe("#071426"); // azul-marinho
    expect(tokens.get("fg")?.toLowerCase()).toBe("#f4f1e8"); // creme
    expect(tokens.get("brand")?.toLowerCase()).toBe("#0048d6"); // azul elétrico
    expect(tokens.get("accent")?.toLowerCase()).toBe("#fcfc04"); // amarelo ácido
  });

  it("o azul da marca não tem contraste para texto — e não é usado como texto", () => {
    expect(ratio(t("brand"), canvas)).toBeLessThan(4.5);
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir)) {
        const p = join(dir, e);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p) && /\b(?:text|fill|stroke|decoration|placeholder)-brand(?!-fg)\b/.test(readFileSync(p, "utf8")))
          offenders.push(p);
      }
    };
    walk("src");
    expect(offenders).toEqual([]);
  });

  it("hero: o degradê de leitura é o único gradiente e cobre a faixa onde o texto pode encostar", () => {
    const css = readFileSync("src/styles/tokens.css", "utf8");
    const gradients = [...css.matchAll(/--xf-gradient-([\w-]+):/g)].map((m) => m[1]);
    expect(gradients).toEqual(["hero-read"]);
    const def = css.match(/--xf-gradient-hero-read:\s*([^;]+);/)![1];
    // Só marinho oficial e transparência — nenhuma cor nova.
    expect(def.replace(/var\(--xf-color-canvas\)|transparent|linear-gradient|90deg|\d+%|[\s,()]/g, "")).toBe("");
    // Faixa sólida: o texto do hero encosta na imagem por até 20% da largura dela (HomeHero).
    const solid = Number(def.match(/var\(--xf-color-canvas\)\s+(\d+)%\s*,\s*transparent/)![1]);
    expect(solid).toBeGreaterThanOrEqual(20);
    // Logo, o texto do hero está sempre sobre marinho puro: os pares "sobre fundo" acima valem para ele.
    expect(ratio(t("fg"), canvas)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(t("fg-subtle"), canvas)).toBeGreaterThanOrEqual(4.5);
  });

  it("aviso (laranja) e destaque (amarelo) são cores distintas", () => {
    const [w, a] = [t("warning"), t("accent")];
    const dist = Math.hypot(w[0] - a[0], w[1] - a[1], w[2] - a[2]);
    expect(dist).toBeGreaterThan(120);
  });
});
