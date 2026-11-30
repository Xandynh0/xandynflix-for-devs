// Trilha aprovada (curadoria de 26/11/2026). Somente códigos XF — os títulos vêm do catálogo.
import type { Trail } from "../model";
import { any, one } from "./helpers";

export const ux: Trail = {
  slug: "ux-design",
  area: "design-e-criatividade",
  name: "UX Design",
  objective: "Pesquisar usuários, estruturar informação, mapear jornadas e validar soluções.",
  entry: "Nenhuma.",
  status: "com_lacunas",
  completion: "As 7 etapas obrigatórias.",
  steps: [
    { label: "O universo de UX", ...one("XF-081", { why: "Porta de entrada: o que é experiência em produtos digitais." }) },
    { label: "Design Thinking", ...one("XF-087", { precedence: [any("XF-081")], why: "Resolver problemas com inovação e colaboração." }) },
    { label: "Pesquisa e análise heurística", ...one("XF-084", { precedence: [any("XF-087")], why: "Técnicas de pesquisa, desk research e análise heurística." }) },
    { label: "Personas", ...one("XF-085", { precedence: [any("XF-084")], recommended: [any("XF-084")], why: "Personas a partir da pesquisa." }) },
    { label: "Mapeamentos estratégicos", ...one("XF-083", { precedence: [any("XF-085")], recommended: [any("XF-084"), any("XF-085")], why: "Jornadas e mapeamentos." }) },
    { label: "Arquitetura da informação", ...one("XF-086", { precedence: [any("XF-083")], why: "Estruturar a navegação." }) },
    { label: "Teste de usabilidade", ...one("XF-094", { precedence: [any("XF-086")], recommended: [any("XF-084")], why: "O único curso de validação com usuários do catálogo." }) },
  ],
  complements: [
    { code: "XF-082", when: "A qualquer momento. Figma." },
    { code: "XF-091", when: "A qualquer momento. Design visual." },
    { code: "XF-090", when: "A qualquer momento. Prototipação." },
  ],
  warnings: [
    {
      kind: "ausente",
      at: { summary: true },
      text: "Esta trilha não é uma formação completa em UX. Ainda faltam acessibilidade, service design, estratégia de produto e analytics; métricas de UX, pesquisa quantitativa e UX writing aparecem de forma parcial.",
    },
    { kind: "informativo", at: { summary: true }, text: "O curso de acessibilidade (WCAG) existe no Drive, mas está sem vídeos." },
    { kind: "nao_confirmado", at: { step: 0, position: "in" }, text: "A profundidade deste curso não foi confirmada: os títulos das aulas são metafóricos." },
    { kind: "informativo", at: { step: 4, position: "in" }, text: "Os cursos XF-083, XF-084 e XF-085 se sobrepõem em pesquisa e entrevista." },
    { kind: "informativo", at: { step: 6, position: "in" }, text: "Um vídeo deste curso está sem duração no Drive." },
  ],
};
