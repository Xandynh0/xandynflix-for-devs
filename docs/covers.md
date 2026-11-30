# Capas definitivas — mapeamento (Etapa 6.5; atualizado em 26/11/2026 para 125 cursos)

Direção aprovada: **Sinal Humano** (Futuristic Digital Art com rostos humanos; famílias
Dissolução, Fratura luminosa e Grade). As 4 amostras do Gemini são só referência.

## Regras

- Arquivo em `src/covers/`, nome **só com o código**: `xf-NNN.webp` (minúsculas no arquivo).
- Código = número do curso com 3 dígitos. Número repetido: o 2º curso pela posição no catálogo
  recebe o sufixo **B** (`xf-031b`). O app calcula isso sozinho (`ordinal`, no backend).
- Nunca título do curso nem id do Drive no nome ou nos metadados. Somente imagens próprias.
- 16:9, 1280×720, WebP (ou AVIF/JPEG/PNG), até 400 KB. Rosto no terço superior.
- Arquivo ausente → bloco neutro no lugar da capa (nenhuma imagem de outro curso). Exceção de
  transição: enquanto **nenhuma** capa definitiva existir em `src/covers/`, o app usa a imagem
  provisória local (`assets/`, fora do git).

## Códigos (125 capas)

- XF-001 a XF-080 e XF-031B: acervo original (81 cursos).
- XF-081 a XF-124: cursos adicionados em 26/11/2026 (44 cursos).
- **Categoria** = a mesma usada pelas conquistas (`category_for`, em `crates/store/src/gamification.rs`).
  A área de conhecimento de cada curso é definida pela curadoria e pode ser diferente.
- Hoje, XF-089 e XF-095 a XF-099 não têm vídeos no Drive e ficam ocultos no app; as capas podem
  ser produzidas depois, quando o conteúdo for reposto.

| Código | Arquivo | Curso nº | Categoria |
|---|---|---|---|
| XF-001 | `xf-001.webp` | 1 | Programação |
| XF-002 | `xf-002.webp` | 2 | Programação |
| XF-003 | `xf-003.webp` | 3 | Programação |
| XF-004 | `xf-004.webp` | 4 | DevOps |
| XF-005 | `xf-005.webp` | 5 | Desenvolvimento Web |
| XF-006 | `xf-006.webp` | 6 | Desenvolvimento Web |
| XF-007 | `xf-007.webp` | 7 | Banco de Dados |
| XF-008 | `xf-008.webp` | 8 | Banco de Dados |
| XF-009 | `xf-009.webp` | 9 | Inteligência Artificial |
| XF-010 | `xf-010.webp` | 10 | Inteligência Artificial |
| XF-011 | `xf-011.webp` | 11 | Inteligência Artificial |
| XF-012 | `xf-012.webp` | 12 | Inteligência Artificial |
| XF-013 | `xf-013.webp` | 13 | Inteligência Artificial |
| XF-014 | `xf-014.webp` | 14 | Inteligência Artificial |
| XF-015 | `xf-015.webp` | 15 | DevOps |
| XF-016 | `xf-016.webp` | 16 | Ferramentas |
| XF-017 | `xf-017.webp` | 17 | Ferramentas |
| XF-018 | `xf-018.webp` | 18 | Programação |
| XF-019 | `xf-019.webp` | 19 | Programação |
| XF-020 | `xf-020.webp` | 20 | Cibersegurança |
| XF-021 | `xf-021.webp` | 21 | Programação |
| XF-022 | `xf-022.webp` | 22 | DevOps |
| XF-023 | `xf-023.webp` | 23 | DevOps |
| XF-024 | `xf-024.webp` | 24 | Desenvolvimento Web |
| XF-025 | `xf-025.webp` | 25 | Banco de Dados |
| XF-026 | `xf-026.webp` | 26 | DevOps |
| XF-027 | `xf-027.webp` | 27 | DevOps |
| XF-028 | `xf-028.webp` | 28 | Inteligência Artificial |
| XF-029 | `xf-029.webp` | 29 | Inteligência Artificial |
| XF-030 | `xf-030.webp` | 30 | Inteligência Artificial |
| XF-031 | `xf-031.webp` | 31 | Inteligência Artificial |
| XF-031B | `xf-031b.webp` | 31B | Programação |
| XF-032 | `xf-032.webp` | 32 | Ferramentas |
| XF-033 | `xf-033.webp` | 33 | Ferramentas |
| XF-034 | `xf-034.webp` | 34 | DevOps |
| XF-035 | `xf-035.webp` | 35 | Desenvolvimento Web |
| XF-036 | `xf-036.webp` | 36 | DevOps |
| XF-037 | `xf-037.webp` | 37 | Programação |
| XF-038 | `xf-038.webp` | 38 | Programação |
| XF-039 | `xf-039.webp` | 39 | Programação |
| XF-040 | `xf-040.webp` | 40 | Programação |
| XF-041 | `xf-041.webp` | 41 | Programação |
| XF-042 | `xf-042.webp` | 42 | Programação |
| XF-043 | `xf-043.webp` | 43 | Programação |
| XF-044 | `xf-044.webp` | 44 | Programação |
| XF-045 | `xf-045.webp` | 45 | Programação |
| XF-046 | `xf-046.webp` | 46 | Banco de Dados |
| XF-047 | `xf-047.webp` | 47 | Banco de Dados |
| XF-048 | `xf-048.webp` | 48 | Banco de Dados |
| XF-049 | `xf-049.webp` | 49 | Programação |
| XF-050 | `xf-050.webp` | 50 | Programação |
| XF-051 | `xf-051.webp` | 51 | Banco de Dados |
| XF-052 | `xf-052.webp` | 52 | Banco de Dados |
| XF-053 | `xf-053.webp` | 53 | Banco de Dados |
| XF-054 | `xf-054.webp` | 54 | Banco de Dados |
| XF-055 | `xf-055.webp` | 55 | Banco de Dados |
| XF-056 | `xf-056.webp` | 56 | Programação |
| XF-057 | `xf-057.webp` | 57 | Programação |
| XF-058 | `xf-058.webp` | 58 | Programação |
| XF-059 | `xf-059.webp` | 59 | Programação |
| XF-060 | `xf-060.webp` | 60 | Banco de Dados |
| XF-061 | `xf-061.webp` | 61 | Desenvolvimento Web |
| XF-062 | `xf-062.webp` | 62 | Desenvolvimento Web |
| XF-063 | `xf-063.webp` | 63 | Programação |
| XF-064 | `xf-064.webp` | 64 | Desenvolvimento Web |
| XF-065 | `xf-065.webp` | 65 | Desenvolvimento Web |
| XF-066 | `xf-066.webp` | 66 | Desenvolvimento Web |
| XF-067 | `xf-067.webp` | 67 | Desenvolvimento Web |
| XF-068 | `xf-068.webp` | 68 | Desenvolvimento Web |
| XF-069 | `xf-069.webp` | 69 | Programação |
| XF-070 | `xf-070.webp` | 70 | Programação |
| XF-071 | `xf-071.webp` | 71 | Programação |
| XF-072 | `xf-072.webp` | 72 | Programação |
| XF-073 | `xf-073.webp` | 73 | Programação |
| XF-074 | `xf-074.webp` | 74 | Programação |
| XF-075 | `xf-075.webp` | 75 | DevOps |
| XF-076 | `xf-076.webp` | 76 | DevOps |
| XF-077 | `xf-077.webp` | 77 | DevOps |
| XF-078 | `xf-078.webp` | 78 | DevOps |
| XF-079 | `xf-079.webp` | 79 | Cibersegurança |
| XF-080 | `xf-080.webp` | 80 | Ferramentas |
| XF-081 | `xf-081.webp` | 81 | Design |
| XF-082 | `xf-082.webp` | 82 | Design |
| XF-083 | `xf-083.webp` | 83 | Design |
| XF-084 | `xf-084.webp` | 84 | Design |
| XF-085 | `xf-085.webp` | 85 | Design |
| XF-086 | `xf-086.webp` | 86 | Design |
| XF-087 | `xf-087.webp` | 87 | Design |
| XF-088 | `xf-088.webp` | 88 | Design |
| XF-089 | `xf-089.webp` | 89 | Design |
| XF-090 | `xf-090.webp` | 90 | Design |
| XF-091 | `xf-091.webp` | 91 | Design |
| XF-092 | `xf-092.webp` | 92 | Design |
| XF-093 | `xf-093.webp` | 93 | Design |
| XF-094 | `xf-094.webp` | 94 | Design |
| XF-095 | `xf-095.webp` | 95 | Mobile |
| XF-096 | `xf-096.webp` | 96 | Mobile |
| XF-097 | `xf-097.webp` | 97 | Mobile |
| XF-098 | `xf-098.webp` | 98 | Mobile |
| XF-099 | `xf-099.webp` | 99 | Mobile |
| XF-100 | `xf-100.webp` | 100 | Mobile |
| XF-101 | `xf-101.webp` | 101 | Mobile |
| XF-102 | `xf-102.webp` | 102 | Mobile |
| XF-103 | `xf-103.webp` | 103 | Mobile |
| XF-104 | `xf-104.webp` | 104 | Mobile |
| XF-105 | `xf-105.webp` | 105 | Mobile |
| XF-106 | `xf-106.webp` | 106 | Mobile |
| XF-107 | `xf-107.webp` | 107 | Mobile |
| XF-108 | `xf-108.webp` | 108 | Cibersegurança |
| XF-109 | `xf-109.webp` | 109 | Cibersegurança |
| XF-110 | `xf-110.webp` | 110 | Cibersegurança |
| XF-111 | `xf-111.webp` | 111 | Cibersegurança |
| XF-112 | `xf-112.webp` | 112 | Cibersegurança |
| XF-113 | `xf-113.webp` | 113 | Cibersegurança |
| XF-114 | `xf-114.webp` | 114 | Cibersegurança |
| XF-115 | `xf-115.webp` | 115 | Cibersegurança |
| XF-116 | `xf-116.webp` | 116 | Cibersegurança |
| XF-117 | `xf-117.webp` | 117 | Cibersegurança |
| XF-118 | `xf-118.webp` | 118 | Cibersegurança |
| XF-119 | `xf-119.webp` | 119 | Cibersegurança |
| XF-120 | `xf-120.webp` | 120 | Cibersegurança |
| XF-121 | `xf-121.webp` | 121 | Cibersegurança |
| XF-122 | `xf-122.webp` | 122 | DevOps |
| XF-123 | `xf-123.webp` | 123 | DevOps |
| XF-124 | `xf-124.webp` | 124 | DevOps |
