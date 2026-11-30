// Trilha aprovada (curadoria de 26/11/2026). Somente códigos XF — os títulos vêm do catálogo.
// O pré-requisito é o CONHECIMENTO de Figma (o XF-082 atende), não o curso: sem dependências
// artificiais entre XF-088, XF-090 e XF-092.
import type { Trail } from "../model";
import { any, knows, one } from "./helpers";

const figma = knows("Figma básico", "XF-082");

export const ui: Trail = {
  slug: "ui-design-e-figma",
  area: "design-e-criatividade",
  name: "UI Design e Figma",
  objective: "Criar interfaces consistentes, responsivas e prototipadas no Figma.",
  entry: "Nenhuma.",
  status: "com_lacunas",
  completion: "As 5 etapas obrigatórias.",
  steps: [
    { label: "Figma básico", ...one("XF-082", { why: "Conhecer a ferramenta usada no resto da trilha." }) },
    { label: "Design visual", ...one("XF-091", { precedence: [any("XF-082")], why: "Fundamentos de design em produtos digitais. Não tem pré-requisito técnico." }) },
    { label: "Componentes", ...one("XF-088", { knowledge: [figma], precedence: [any("XF-091")], why: "Componentes no Figma." }) },
    { label: "Interatividade e prototipação", ...one("XF-090", { knowledge: [figma], precedence: [any("XF-088")], recommended: [any("XF-088")], why: "Protótipos interativos." }) },
    {
      label: "Interfaces responsivas",
      ...one("XF-092", { knowledge: [figma], precedence: [any("XF-090")], recommended: [any("XF-088"), any("XF-090")], why: "Interfaces que se adaptam a cada tela." }),
    },
  ],
  complements: [
    { code: "XF-081", when: "A qualquer momento. Visão de UX." },
    { code: "XF-094", when: "A qualquer momento. Validação com usuários." },
    { code: "XF-061", when: "Para quem vai implementar o design." },
  ],
  warnings: [
    {
      kind: "informativo",
      at: { summary: true },
      text: "Design System e Acessibilidade existem no Drive, mas estão incompletos ou sem vídeos; esta trilha não os cobre por inteiro.",
    },
    {
      kind: "ausente",
      at: { summary: true },
      text: "Ainda faltam acessibilidade e diretrizes de plataforma. Handoff para desenvolvimento, microinterações e IA no Figma aparecem de forma parcial.",
    },
  ],
};
