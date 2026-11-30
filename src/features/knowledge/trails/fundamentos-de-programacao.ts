// Trilha aprovada (curadoria). Somente códigos XF — os títulos vêm do catálogo.
// Alterar sequência, papéis, pré-requisitos ou avisos exige nova aprovação da curadoria.
import type { Trail } from "../model";
import { any } from "./helpers";

export const fundamentos: Trail = {
  slug: "fundamentos-de-programacao",
  area: "tecnologia-e-programacao",
  name: "Fundamentos de Programação",
  objective: "Levar quem nunca programou até lógica, algoritmos clássicos e estruturas de dados, com JavaScript como linguagem principal.",
  status: "com_lacunas",
  completion: "Etapas 1 a 5. A etapa 1 pode ser dispensada por quem já tem conhecimento prévio.",
  steps: [
    {
      label: "Pensamento computacional",
      paths: [
        {
          courses: [
            {
              code: "XF-031B",
              skippable: true,
              why: "Introduz computação e lógica sem depender de linguagem. Dispensável para quem já tem conhecimento prévio.",
            },
          ],
        },
      ],
    },
    {
      label: "Lógica com JavaScript",
      paths: [
        {
          courses: [
            {
              code: "XF-063",
              recommended: [any("XF-031B")],
              why: "Base de código para todo o resto: variáveis, condições, laços, funções, arrays, objetos e módulos.",
            },
          ],
        },
      ],
    },
    {
      label: "Algoritmos de ordenação",
      paths: [{ courses: [{ code: "XF-037", technical: [any("XF-063")], why: "Selection sort, insertion sort e análise de complexidade." }] }],
    },
    {
      label: "Ordenação e busca",
      paths: [{ courses: [{ code: "XF-038", technical: [any("XF-037")], why: "Continuação direta: merge sort, recursão, quick sort e busca binária." }] }],
    },
    {
      label: "Estruturas de dados",
      paths: [
        {
          courses: [
            {
              code: "XF-039",
              technical: [any("XF-063")],
              recommended: [any("XF-038")],
              why: "Fila, pilha, lista ligada, Map e Set. O XF-038 vem antes só pela progressão de complexidade.",
            },
          ],
        },
      ],
    },
  ],
  complements: [
    { code: "XF-033", when: "A qualquer momento; ajuda a executar JavaScript no terminal." },
    { code: "XF-017", when: "A qualquer momento; Git é boa prática desde o início." },
  ],
  warnings: [
    {
      kind: "nao_confirmado",
      at: { step: 4, position: "in" },
      text: "Este curso usa classes em JavaScript. O catálogo não tem um curso dedicado a esse tema, e não foi possível confirmar se este curso o apresenta desde o início. O curso XF-063 trata de objetos, base útil para acompanhá-lo.",
    },
    {
      kind: "ausente",
      at: { summary: true },
      text: "Esta trilha cobre lógica, algoritmos de ordenação e busca e estruturas de dados lineares. Árvores, grafos e outras estruturas não lineares ainda não estão no catálogo.",
    },
  ],
};
