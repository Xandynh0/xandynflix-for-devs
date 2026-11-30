// Áreas de conhecimento (Etapa 7) — 8 áreas fixas. Subáreas só onde há cursos classificados.
// Os ids são estáveis e servem de endereço na URL (/areas/:id, ?area=…&subarea=…).
// Textos genéricos: nada de títulos de cursos (repositório público).

export type AreaId =
  | "tecnologia-e-programacao"
  | "inteligencia-artificial"
  | "design-e-criatividade"
  | "negocios-e-financas"
  | "ciencia-e-matematica"
  | "idiomas-e-comunicacao"
  | "engenharia-e-industria"
  | "humanidades";

export type Subarea = { id: string; name: string; description: string; order: number };

export type Area = {
  id: AreaId;
  name: string;
  /** Nome curto para cartazes e filtros estreitos. */
  short: string;
  /** Sigla tipográfica da identidade da área (cartaz e página). */
  mark: string;
  description: string;
  order: number;
  subareas: Subarea[];
};

const sub = (id: string, name: string, description: string, order: number): Subarea => ({ id, name, description, order });

export const AREAS: Area[] = [
  {
    id: "tecnologia-e-programacao",
    name: "Tecnologia e Programação",
    short: "Tecnologia",
    mark: "TEC",
    description: "Da lógica de programação à infraestrutura: linguagens, web, dados, segurança, nuvem e as ferramentas do dia a dia de quem desenvolve.",
    order: 1,
    subareas: [
      sub("fundamentos-de-programacao", "Fundamentos de Programação", "Lógica, algoritmos e estruturas de dados.", 1),
      sub("desenvolvimento-web", "Desenvolvimento Web", "HTML, CSS, JavaScript, TypeScript, React e o protocolo da web.", 2),
      sub("back-end-java", "Back-End Java", "Java, orientação a objetos, Spring e APIs REST.", 3),
      sub("python", "Python", "A linguagem Python, da primeira aplicação a APIs e dados.", 4),
      sub("outras-linguagens", "Outras linguagens", "Node.js, C#, Go e Kotlin.", 5),
      sub("banco-de-dados", "Banco de Dados", "SQL, bancos relacionais e não relacionais, persistência.", 6),
      sub("devops-e-infraestrutura", "DevOps e Infraestrutura", "Terminal, Linux, redes, containers, orquestração e integração contínua.", 7),
      sub("cloud", "Cloud", "Modelos de nuvem, identidades e redes em nuvem.", 8),
      sub("ciberseguranca", "Cibersegurança", "Princípios de segurança, AppSec, criptografia e testes de invasão autorizados.", 9),
      sub("arquitetura-de-software", "Arquitetura de Software", "Design orientado a domínio, microsserviços e mensageria.", 10),
      sub("mobile", "Mobile", "Aplicativos com Flutter e React Native.", 11),
      sub("ferramentas", "Ferramentas", "Controle de versão e colaboração.", 12),
    ],
  },
  {
    id: "inteligencia-artificial",
    name: "Inteligência Artificial",
    short: "IA",
    mark: "IA",
    description: "Modelos de linguagem na prática: engenharia de prompt, RAG, agentes e desenvolvimento assistido por IA.",
    order: 2,
    subareas: [sub("ia-generativa-e-llms", "IA Generativa e LLMs", "Prompts, RAG, agentes, ajuste fino e IA aplicada ao desenvolvimento.", 1)],
  },
  {
    id: "design-e-criatividade",
    name: "Design e Criatividade",
    short: "Design",
    mark: "DES",
    description: "Experiência e interface: pesquisa com usuários, arquitetura da informação, design visual e prototipação no Figma.",
    order: 3,
    subareas: [
      sub("ux-design", "UX Design", "Pesquisa, personas, mapeamentos, arquitetura da informação e validação.", 1),
      sub("ui-design", "UI Design", "Figma, componentes, design visual, prototipação e responsividade.", 2),
    ],
  },
  {
    id: "negocios-e-financas",
    name: "Negócios e Finanças",
    short: "Negócios",
    mark: "NEG",
    description: "Gestão, agilidade e inovação aplicadas a projetos e produtos.",
    order: 4,
    subareas: [sub("gestao-e-agilidade", "Gestão e Agilidade", "Métodos ágeis e gestão de projetos.", 1)],
  },
  {
    id: "ciencia-e-matematica",
    name: "Ciência e Matemática",
    short: "Ciência",
    mark: "CIE",
    description: "Matemática, estatística e ciências.",
    order: 5,
    subareas: [],
  },
  {
    id: "idiomas-e-comunicacao",
    name: "Idiomas e Comunicação",
    short: "Idiomas",
    mark: "IDI",
    description: "Línguas estrangeiras, escrita e comunicação.",
    order: 6,
    subareas: [],
  },
  {
    id: "engenharia-e-industria",
    name: "Engenharia e Indústria",
    short: "Engenharia",
    mark: "ENG",
    description: "Engenharias, eletrônica e processos industriais.",
    order: 7,
    subareas: [],
  },
  {
    id: "humanidades",
    name: "Humanidades",
    short: "Humanidades",
    mark: "HUM",
    description: "História, filosofia, artes e ciências sociais.",
    order: 8,
    subareas: [],
  },
];

export const areaById = (id: string | null | undefined): Area | null => AREAS.find((a) => a.id === id) ?? null;

export function subareaById(id: string | null | undefined): { area: Area; subarea: Subarea } | null {
  for (const area of AREAS) {
    const subarea = area.subareas.find((s) => s.id === id);
    if (subarea) return { area, subarea };
  }
  return null;
}

/** Índice de exibição da área ("01", "02"…). */
export const areaIndex = (a: Area) => String(a.order).padStart(2, "0");
