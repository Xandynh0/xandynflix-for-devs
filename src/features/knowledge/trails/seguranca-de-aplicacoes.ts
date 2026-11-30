// Trilha aprovada (curadoria de 26/11/2026). Somente códigos XF — os títulos vêm do catálogo.
// Alterar sequência, papéis, pré-requisitos ou avisos exige nova aprovação da curadoria.
import type { Trail } from "../model";
import { any, one, text } from "./helpers";

export const appSec: Trail = {
  slug: "seguranca-de-aplicacoes",
  area: "tecnologia-e-programacao",
  name: "Segurança de Aplicações (AppSec)",
  objective: "Projetar, desenvolver e revisar aplicações web e APIs com segurança.",
  entry: "Quem já desenvolve para web. O XF-113 é recomendado para quem não tem essa base.",
  status: "com_lacunas",
  completion: "As 5 etapas obrigatórias.",
  steps: [
    { label: "Princípios e riscos", ...one("XF-108", { why: "Princípios, riscos e pensamento de segurança: a base de todas as trilhas de segurança." }) },
    {
      label: "OWASP Top 10",
      ...one("XF-115", {
        precedence: [any("XF-108")],
        recommended: [any("XF-035"), any("XF-113"), text("Experiência com desenvolvimento web")],
        why: "Panorama das vulnerabilidades mais comuns e de como mitigá-las.",
      }),
    },
    {
      label: "Criptografia",
      ...one("XF-111", {
        precedence: [any("XF-115")],
        why: "O XF-115 apresenta as falhas criptográficas; este curso aprofunda hash, HMAC, PKI e TLS.",
      }),
    },
    { label: "Segurança web em profundidade", ...one("XF-117", { precedence: [any("XF-111")], recommended: [any("XF-115")], why: "Aprofundamento em segurança de aplicações web." }) },
    { label: "Segurança de APIs", ...one("XF-119", { precedence: [any("XF-117")], recommended: [any("XF-117"), any("XF-114")], why: "Fecha a trilha com a segurança de APIs." }) },
  ],
  complements: [
    { code: "XF-113", when: "Antes do XF-115 (recomendado). Fundamentos web vistos pela segurança." },
    { code: "XF-035", when: "Antes do XF-115." },
    { code: "XF-114", when: "Antes do XF-119; o Burp Suite é usado nele." },
    { code: "XF-118", when: "Depois do XF-117, para ver as falhas do lado ofensivo." },
    { code: "XF-121", when: "Depois do XF-117. AppSec para aplicativos." },
    { code: "XF-020", technical: [any("XF-002")], when: "Depois do XF-117. Aplicação em Spring." },
    { code: "XF-079", when: "A qualquer momento. Governança, regulamentos e gestão de riscos." },
    { code: "XF-109", when: "A qualquer momento. Redes e dispositivos de segurança." },
  ],
  warnings: [
    {
      kind: "informativo",
      at: { summary: true },
      text: "Os cursos XF-115, XF-117 e XF-119 voltam a temas como controle de acesso, autenticação e SSRF em profundidades diferentes; a repetição é intencional.",
    },
    {
      kind: "nao_confirmado",
      at: { summary: true },
      text: "Pipelines de DevSecOps e ferramentas de análise automática de código (SAST e DAST) não foram confirmados no catálogo. A linguagem dos laboratórios também não foi confirmada.",
    },
    {
      kind: "ausente",
      at: { summary: true },
      text: "Revisão de código segura como disciplina ainda não está no catálogo. Modelagem de ameaças, cadeia de suprimentos, logging e monitoramento aparecem de forma parcial.",
    },
  ],
};
