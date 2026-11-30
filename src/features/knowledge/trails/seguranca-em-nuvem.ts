// Trilha aprovada (curadoria de 26/11/2026). Somente códigos XF — os títulos vêm do catálogo.
// 3 etapas; as etapas 2 e 3 podem ser feitas em qualquer ordem.
import type { Trail } from "../model";
import { any, one } from "./helpers";

export const nuvem: Trail = {
  slug: "seguranca-em-nuvem",
  area: "tecnologia-e-programacao",
  name: "Segurança em Nuvem",
  objective: "Entender modelos de nuvem e proteger identidades e redes em ambientes de nuvem.",
  entry: "Noções de redes (endereçamento e sub-redes) e de segurança.",
  status: "com_lacunas",
  completion: "As 3 etapas obrigatórias. As etapas 2 e 3 podem ser feitas em qualquer ordem.",
  steps: [
    { label: "Fundamentos de nuvem", ...one("XF-122", { why: "Modelos de nuvem e responsabilidades de segurança." }) },
    {
      label: "Identidades e acessos",
      freeOrderGroup: "base-nuvem",
      ...one("XF-123", { precedence: [any("XF-122")], recommended: [any("XF-108")], why: "Gestão de identidades e acessos. Pode ser feito antes ou depois do XF-124." }),
    },
    {
      label: "Redes em nuvem",
      freeOrderGroup: "base-nuvem",
      ...one("XF-124", {
        precedence: [any("XF-122")],
        recommended: [{ anyOf: ["XF-109", "XF-036"], note: "recomendação forte" }],
        why: "VPCs e sub-redes. Pode ser feito antes ou depois do XF-123.",
      }),
    },
  ],
  complements: [
    { code: "XF-108", when: "Recomendado antes do XF-123." },
    { code: "XF-109", when: "Recomendado antes do XF-124." },
    { code: "XF-036", when: "Recomendado antes do XF-124." },
    { code: "XF-015", when: "A qualquer momento. Prática na AWS." },
    { code: "XF-078", when: "A qualquer momento. Infraestrutura como código, com prática na AWS." },
    { code: "XF-076", when: "A qualquer momento." },
    { code: "XF-111", when: "A qualquer momento." },
  ],
  warnings: [
    {
      kind: "informativo",
      at: { summary: true },
      text: "Formação conceitual e de arquitetura segura, com prática pontual no Azure. Exercícios na AWS estão nos complementares XF-015 e XF-078.",
    },
    {
      kind: "ausente",
      at: { summary: true },
      text: "Ainda não cobre segurança de containers e Kubernetes, CSPM, gestão de chaves em nuvem, conformidade nem custos. Monitoramento e governança aparecem de forma parcial.",
    },
    { kind: "nao_confirmado", at: { summary: true }, text: "A prática em AWS e GCP nesta trilha não foi confirmada; só o Azure aparece em aulas do XF-123." },
    { kind: "informativo", at: { step: 2, position: "in" }, text: "O curso pressupõe noções de endereçamento IP e sub-redes (XF-109 ou XF-036)." },
  ],
};
