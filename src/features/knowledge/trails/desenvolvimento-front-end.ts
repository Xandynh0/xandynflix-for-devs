// Trilha aprovada (curadoria). Somente códigos XF — os títulos vêm do catálogo.
// Alterar sequência, papéis, pré-requisitos ou avisos exige nova aprovação da curadoria.
import type { Trail } from "../model";
import { any, knows, text } from "./helpers";

export const frontEnd: Trail = {
  slug: "desenvolvimento-front-end",
  area: "tecnologia-e-programacao",
  name: "Desenvolvimento Front-End",
  objective: "Ir de Git e HTML/CSS até aplicações React com TypeScript consumindo APIs.",
  status: "com_lacunas",
  completion: "Etapas 1 a 4, um caminho de React (XF-068, ou XF-065 → XF-024), XF-005 e XF-006.",
  steps: [
    {
      label: "Git",
      paths: [
        {
          courses: [
            {
              code: "XF-017",
              why: "Vem primeiro por organização do trabalho, mas não é pré-requisito técnico de HTML/CSS.",
            },
          ],
        },
      ],
    },
    {
      label: "HTML/CSS",
      paths: [
        {
          courses: [
            {
              code: "XF-062",
              technical: [text("HTML básico (lacuna externa: fora do catálogo)")],
              why: "Primeiro montar o layout: classes, box model e Flexbox.",
            },
            {
              code: "XF-061",
              technical: [any("XF-062")],
              recommended: [any("XF-017")],
              why: "Depois adaptar o layout: unidades relativas, media queries e publicação.",
            },
          ],
        },
      ],
    },
    {
      label: "JavaScript",
      paths: [
        {
          courses: [
            {
              code: "XF-063",
              why: "Ensina JavaScript no terminal. A posição depois do HTML/CSS é ordem sugerida, não dependência.",
            },
          ],
        },
      ],
    },
    {
      label: "JavaScript para Web (DOM)",
      paths: [
        {
          courses: [
            {
              code: "XF-064",
              technical: [any("XF-062")],
              recommended: [any("XF-063")],
              why: "Manipula uma página (elementos, eventos, classes CSS). O curso reapresenta funções e listas.",
            },
          ],
        },
      ],
    },
    {
      label: "React",
      paths: [
        {
          label: "Caminho A · JavaScript",
          courses: [
            {
              code: "XF-068",
              technical: [any("XF-062"), any("XF-063", "XF-064")],
              recommended: [any("XF-064")],
              why: "React com JavaScript. Não exige orientação a objetos.",
            },
          ],
        },
        {
          label: "Caminho B · TypeScript",
          courses: [
            {
              code: "XF-065",
              technical: [any("XF-063")],
              recommended: [any("XF-064")],
              why: "TypeScript a partir de JavaScript, antes do React com TypeScript.",
            },
            {
              code: "XF-024",
              technical: [any("XF-065"), any("XF-062")],
              recommended: [any("XF-064")],
              why: "React com TypeScript. A refatoração de class components é tratada dentro do curso.",
            },
          ],
        },
      ],
    },
    {
      label: "Integração com APIs",
      paths: [
        {
          courses: [
            {
              code: "XF-005",
              technical: [any("XF-068", "XF-024")],
              recommended: [any("XF-035")],
              why: "CRUD contra uma API depois de qualquer um dos caminhos de React.",
            },
          ],
        },
      ],
    },
    {
      label: "React Query",
      paths: [
        {
          courses: [
            {
              code: "XF-006",
              technical: [any("XF-068", "XF-024")],
              precedence: [any("XF-005")],
              why: "Primeiro a busca de dados “manual”, depois a camada que a substitui.",
            },
          ],
        },
      ],
    },
  ],
  complements: [
    { code: "XF-035", when: "Recomendado antes da etapa 6." },
    { code: "XF-032", when: "Após a etapa 1 (branch e merge básicos)." },
    { code: "XF-016", technical: [any("XF-017")], when: "Após a etapa 1 (branch, merge, stash, releases)." },
    { code: "XF-065", technical: [any("XF-063")], when: "Para quem concluiu o caminho A, antes do XF-024." },
    { code: "XF-024", technical: [any("XF-065"), any("XF-062")], when: "Para quem concluiu o caminho A, depois do XF-065." },
    { code: "XF-074", technical: [any("XF-063")], when: "A qualquer momento após o XF-063." },
    // Complementares aprovados em 26/11/2026.
    { code: "XF-092", knowledge: [knows("Figma básico", "XF-082")], when: "Após a etapa 2. Visão de design; não substitui o XF-061." },
    { code: "XF-106", recommended: [any("XF-068", "XF-024")], when: "Após a etapa 5 (ramificação mobile)." },
    { code: "XF-107", precedence: [any("XF-106")], recommended: [any("XF-106")], when: "Após o XF-106." },
    { code: "XF-117", when: "Após a etapa 7." },
  ],
  warnings: [
    {
      kind: "nao_confirmado",
      at: { complement: "XF-107" },
      text: "A continuidade do projeto em relação ao XF-106 é provável, mas não foi confirmada.",
    },
    {
      kind: "parcial",
      at: { step: 0, position: "in" },
      text: "Branches e merge não fazem parte deste curso. Esses temas estão nos complementares XF-032 e XF-016.",
    },
    {
      kind: "ausente",
      at: { step: 1, position: "in" },
      text: "O catálogo ainda não tem um curso de HTML básico (estrutura de páginas, tags e semântica). O XF-062 parte desse conhecimento. CSS básico está coberto em parte: classes, box model e estilização de texto aparecem; seletores e cascata não foram confirmados.",
    },
    {
      kind: "ausente",
      at: { step: 5, position: "before" },
      text: "O catálogo ainda não tem um curso de JavaScript assíncrono (Promises, async/await, fetch). Os cursos XF-005 e XF-006 trabalham com chamadas a APIs, que usam esse tipo de código.",
    },
    {
      kind: "ausente",
      at: { summary: true },
      text: "Esta trilha ainda não forma uma base completa de Front-End: além de HTML básico e JavaScript assíncrono, faltam CSS Grid, acessibilidade, testes de front-end e estado global.",
    },
  ],
};
