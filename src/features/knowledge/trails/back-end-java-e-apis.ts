// Trilha aprovada (curadoria). Somente códigos XF — os títulos vêm do catálogo.
// Alterar sequência, papéis, pré-requisitos ou avisos exige nova aprovação da curadoria.
import type { Trail } from "../model";
import { any, text, one } from "./helpers";

export const backEndJava: Trail = {
  slug: "back-end-java-e-apis",
  area: "tecnologia-e-programacao",
  name: "Back-End Java e APIs",
  objective: "Levar do Java básico a APIs REST com Spring Boot, segurança, testes e Docker.",
  status: "com_lacunas",
  completion: "Etapas 1 a 14.",
  steps: [
    { label: "Primeira aplicação Java", ...one("XF-040", { recommended: [any("XF-031B")], why: "Ensina a linguagem do zero." }) },
    { label: "Orientação a objetos", ...one("XF-001", { technical: [any("XF-040")], why: "Encapsulamento, herança e polimorfismo, continuando o projeto anterior." }) },
    { label: "Coleções", ...one("XF-041", { technical: [any("XF-001")], why: "Listas, construtores e ordenação." }) },
    { label: "APIs, arquivos e erros", ...one("XF-042", { technical: [any("XF-041")], recommended: [any("XF-035")], why: "Primeiro contato com HTTP, JSON e exceções." }) },
    { label: "Lambdas, streams e Spring", ...one("XF-044", { technical: [any("XF-042"), any("XF-041")], why: "Streams e o primeiro projeto com Spring." }) },
    { label: "SQL", ...one("XF-053", { precedence: [text("Antes do XF-048")], why: "SQL básico com chaves e JOINs, base para a persistência." }) },
    { label: "Persistência com Spring Data JPA", ...one("XF-048", { technical: [any("XF-044")], recommended: [any("XF-053"), any("XF-025")], why: "Entidades, relacionamentos e JPQL." }) },
    { label: "API REST com Spring Boot", ...one("XF-002", { technical: [any("XF-001"), any("XF-041")], precedence: [any("XF-048")], recommended: [any("XF-053"), any("XF-035")], why: "O curso central de APIs REST do catálogo." }) },
    { label: "Exceções em APIs", ...one("XF-043", { technical: [{ anyOf: ["XF-002"], note: "controllers" }], precedence: [any("XF-002")], recommended: [any("XF-042")], why: "Tratamento de erros com controller e Controller Advice." }) },
    { label: "Segurança", ...one("XF-020", { technical: [any("XF-002")], recommended: [any("XF-043")], why: "Autenticação com JWT, perfis e permissões." }) },
    { label: "Testes automatizados", ...one("XF-018", { technical: [any("XF-002")], recommended: [any("XF-043")], why: "JUnit e Mockito em services e controllers." }) },
    { label: "Refatoração e boas práticas", ...one("XF-050", { technical: [any("XF-001"), any("XF-042")], precedence: [any("XF-018")], recommended: [any("XF-018")], why: "Consolidação: SOLID, refatoração e padrões de projeto." }) },
    { label: "Docker", ...one("XF-004", { technical: [any("XF-002")], recommended: [any("XF-076"), any("XF-033")], why: "Containers e Docker Compose aplicados a uma API Spring Boot." }) },
    {
      label: "Testes de integração e CI",
      ...one("XF-019", {
        technical: [any("XF-018"), any("XF-004"), { anyOf: ["XF-017"], note: "GitHub Actions exige repositório no GitHub" }],
        recommended: [any("XF-026")],
        why: "Conclusão da trilha: Testcontainers, testes de integração e GitHub Actions.",
      }),
    },
  ],
  complements: [
    { code: "XF-045", technical: [any("XF-041")], when: "Após o XF-044." },
    { code: "XF-025", recommended: [text("SQL básico (XF-053)")], when: "Após o XF-053, de preferência antes do XF-048." },
    { code: "XF-007", when: "Qualquer momento." },
    { code: "XF-046", technical: [any("XF-001"), any("XF-053")], when: "Antes ou depois do XF-048." },
    { code: "XF-047", technical: [any("XF-046")], when: "Após o XF-046." },
    { code: "XF-049", technical: [any("XF-048")], recommended: [any("XF-035")], when: "Após o XF-048." },
    { code: "XF-035", when: "Antes do XF-042 e do XF-002." },
    { code: "XF-076", when: "Antes ou depois do XF-004." },
    { code: "XF-026", technical: [any("XF-017")], when: "Após o XF-019." },
    { code: "XF-023", technical: [any("XF-002"), any("XF-004")], when: "Após o XF-004 (avançado)." },
    { code: "XF-003", technical: [any("XF-002"), any("XF-018")], recommended: [any("XF-020"), any("XF-019"), any("XF-023")], when: "Após o XF-019 (avançado)." },
    { code: "XF-021", when: "Após a trilha." },
    { code: "XF-022", when: "Após a trilha." },
    { code: "XF-075", recommended: [any("XF-022")], when: "Após a trilha." },
    // Complementares aprovados em 26/11/2026.
    { code: "XF-115", when: "Após o XF-020. Codificação segura, independente de linguagem; amplia o XF-020 sem duplicá-lo." },
    { code: "XF-119", recommended: [any("XF-115")], when: "Após o XF-020." },
  ],
  warnings: [
    {
      kind: "nao_confirmado",
      at: { complement: "XF-119" },
      text: "A linguagem dos laboratórios não foi confirmada. O Burp é configurado no próprio curso.",
    },
    {
      kind: "parcial",
      at: { step: 5, position: "in" },
      text: "O XF-053 cobre SQL básico, chaves e JOINs. Transações e sequências aparecem no complementar XF-025. Alteração de tabelas não foi confirmada no curso principal.",
    },
    {
      kind: "nao_confirmado",
      at: { step: 6, position: "before" },
      text: "Não há no catálogo um curso dedicado aos fundamentos do Spring (injeção de dependências, beans e configuração). Os próximos cursos usam esses recursos e podem apresentá-los ao longo das aulas.",
    },
    { kind: "parcial", at: { step: 7, position: "in" }, text: "Maven aparece de forma pontual. Não há curso dedicado a Maven ou Gradle." },
    {
      kind: "ausente",
      at: { summary: true },
      text: "Esta trilha leva do Java básico a APIs REST com Spring Boot, segurança, testes e Docker. Ainda não cobre documentação de APIs (OpenAPI), deploy em produção, observabilidade nem microsserviços com Spring Cloud.",
    },
    { kind: "parcial", at: { summary: true }, text: "A cobertura de generics, interfaces e Optional é parcial ou não confirmada, e concorrência não está coberta." },
  ],
};
