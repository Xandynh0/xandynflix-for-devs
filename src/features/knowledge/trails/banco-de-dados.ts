// Trilha aprovada (curadoria). Somente códigos XF — os títulos vêm do catálogo.
// Alterar sequência, papéis, pré-requisitos ou avisos exige nova aprovação da curadoria.
import type { Trail } from "../model";
import { any, text, one } from "./helpers";

export const bancoDeDados: Trail = {
  slug: "banco-de-dados",
  area: "tecnologia-e-programacao",
  name: "Banco de Dados",
  objective: "Formação em bancos de dados relacionais: SQL do básico ao avançado, transações, consultas e desempenho.",
  status: "com_lacunas",
  completion: "As 3 etapas obrigatórias.",
  steps: [
    {
      label: "SQL básico",
      ...one("XF-053", { why: "A entrada mais completa em SQL básico: chaves, relacionamentos, JOINs, ordenação, agregação e agrupamento." }),
    },
    {
      label: "DDL, DML e transações",
      ...one("XF-025", {
        precedence: [any("XF-053")],
        recommended: [text("SQL básico do XF-053")],
        why: "DDL e DML, schemas, INSERT SELECT, UPDATE FROM, transações, sequências e modelagem introdutória. A ordem é progressão pedagógica, não dependência técnica.",
      }),
    },
    {
      label: "SQL avançado e desempenho",
      ...one("XF-052", {
        technical: [text("Nenhum comprovado")],
        precedence: [any("XF-025")],
        recommended: [any("XF-053"), any("XF-025")],
        why: "Subqueries, CTEs, concorrência e isolamento, views, stored functions, índices, EXPLAIN e desempenho.",
      }),
    },
  ],
  complements: [
    { code: "XF-007", technical: [text("Nenhum confirmado")], recommended: [text("SQL básico")], when: "A qualquer momento; antes do XF-008 pode ajudar." },
    {
      code: "XF-008",
      technical: [text("SQL básico (XF-053)")],
      recommended: [text("Familiaridade com MySQL; o XF-007 pode ajudar")],
      when: "Após os fundamentos de SQL, de preferência após o XF-052. Especialização em programação no MySQL.",
    },
    { code: "XF-054", recommended: [{ anyOf: ["XF-053"], note: "para comparar os modelos" }], when: "Após a parte relacional, ou a qualquer momento." },
    { code: "XF-055", recommended: [any("XF-033", "XF-034")], when: "A qualquer momento." },
    { code: "XF-046", technical: [any("XF-001"), any("XF-053")], when: "Após os fundamentos de Java e de SQL." },
    { code: "XF-047", technical: [any("XF-046")], when: "Após o JDBC." },
    { code: "XF-048", technical: [any("XF-044")], recommended: [any("XF-053"), any("XF-025")], when: "Dentro da trilha Back-End Java e APIs." },
    // Complementar aprovado em 26/11/2026.
    { code: "XF-117", when: "Após a etapa 1." },
  ],
  warnings: [
    {
      kind: "ausente",
      at: { summary: true },
      text: "Esta trilha obrigatória cobre SQL relacional do básico ao avançado, incluindo modelagem introdutória, transações, consultas e desempenho. Nos conteúdos complementares, oferece uma introdução à programação no MySQL, ao MongoDB e ao Redis. Ainda há lacunas em administração avançada, alta disponibilidade, triggers, procedures em PostgreSQL, bancos colunares e de grafos e engenharia de dados (ETL, pipelines e data warehouse). Segurança de dados aparece de forma parcial, no complementar XF-117.",
    },
    {
      kind: "nao_confirmado",
      at: { step: 1, position: "in" },
      text: "Modelagem de dados aparece de forma introdutória. Não foi possível confirmar se o curso ensina normalização ou diagramas entidade-relacionamento.",
    },
    {
      kind: "informativo",
      at: { step: 2, position: "in" },
      text: "Apesar do nome, este curso trata de SQL profissional em MySQL (consultas avançadas, transações e desempenho), não de pipelines de engenharia de dados. A trilha passa do PostgreSQL ao MySQL: a maior parte do SQL é a mesma, mas há diferenças de sintaxe e de ferramentas.",
    },
    { kind: "parcial", at: { step: 2, position: "in" }, text: "Índices e desempenho são tratados em MySQL. O catálogo não tem conteúdo equivalente confirmado para PostgreSQL." },
    { kind: "informativo", at: { complement: "XF-008" }, text: "Procedures são ensinadas em MySQL. Procedures em PostgreSQL (PL/pgSQL) e triggers não estão no catálogo." },
    { kind: "informativo", at: { complement: "XF-117" }, text: "Só o módulo 2 é diretamente relevante para esta trilha: injeção de SQL em ORM, prepared statement e injeção em NoSQL." },
    { kind: "nao_confirmado", at: { complement: "XF-054" }, text: "Introdução a MongoDB com foco em consultas e agregações. Modelagem de documentos e índices não foram confirmados." },
  ],
};
