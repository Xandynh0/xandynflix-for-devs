// Garante que nenhuma cor fixa seja espalhada pelo código: cores só em src/styles/tokens.css.
// Uso: node scripts/check-design-tokens.mjs [caminhos...]   (padrão: src e index.html)
// Sai com código 1 se encontrar violações. Testes/fixtures só são lidos se passados explicitamente.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const explicit = process.argv.slice(2);
const targets = explicit.length ? explicit : ["src", "index.html"];
const ALLOWED = new Set([join("src", "styles", "tokens.css")]);
// No modo padrão, testes e fixtures (que contêm cores de exemplo de propósito) não contam.
const EXCLUDED_DIRS = explicit.length ? [] : [join("src", "test")];
const EXCLUDED_FILE = explicit.length ? /^$/ : /\.test\.tsx?$/;
const EXT = /\.(tsx?|css|html)$/;

const rules = [
  { name: "cor hexadecimal", re: /(?<![\w&/-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b(?![\w-])/g },
  { name: "função de cor", re: /\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color-mix)\(/g },
  {
    name: "cor arbitrária do Tailwind",
    re: /\b(?:bg|text|border|ring|fill|stroke|from|via|to|shadow|outline|decoration|accent|caret|divide)-\[(?:#|rgb|hsl|oklch|color)/g,
  },
  {
    name: "paleta padrão do Tailwind (use tokens semânticos)",
    re: /\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline|divide)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d{2,3})?\b/g,
  },
];

function walk(path, out = []) {
  if (!statSync(path).isDirectory()) {
    if (EXT.test(path) && !EXCLUDED_FILE.test(path)) out.push(path);
    return out;
  }
  if (EXCLUDED_DIRS.some((d) => relative(d, path) === "" || !relative(d, path).startsWith(".."))) return out;
  for (const e of readdirSync(path)) walk(join(path, e), out);
  return out;
}

const violations = [];
for (const file of targets.flatMap((t) => walk(t))) {
  const rel = relative(process.cwd(), file).split(sep).join(sep);
  if (ALLOWED.has(rel)) continue;
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const r of rules) {
      for (const m of line.matchAll(r.re)) violations.push(`${rel}:${i + 1}  ${r.name}: "${m[0]}"`);
    }
  });
}

if (violations.length) {
  console.error(`✖ ${violations.length} cor(es) fora dos design tokens:\n  ` + violations.join("\n  "));
  console.error("\nUse utilitários semânticos (bg-surface, text-fg-muted, bg-accent...) definidos em src/styles/tokens.css.");
  process.exit(1);
}
console.log("✔ Design tokens: nenhuma cor fixa fora de src/styles/tokens.css");
