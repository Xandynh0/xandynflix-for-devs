# Etapa 3 — Catálogo organizado (plano e regras do classificador)

Objetivo: transformar o espelho do Drive (`drive_items`) numa árvore lógica de cursos, módulos,
aulas e materiais, de forma **determinística, idempotente e reversível por correções manuais**,
sem alterar os dados originais nem o motor de sincronização.

## Decisões aprovadas
| # | Decisão |
|---|---|
| 1 | Tabela única `catalog_nodes` em árvore (Etapa 3.2) |
| 2 | Classificação em transação separada da sincronização |
| 3 | Pastas sem mídia: papel `ignored`, ocultas e pendentes de revisão |
| 4 | Título limpo (sem numeração e carga horária); nome original preservado; horas como metadado |
| 5 | Lacunas numéricas não geram aulas inexistentes (`NUMBER_GAP` é informativo) |
| 6 | Desafio/Projeto/Exercício: apenas marcadores (`tags`), papel inalterado |
| 7 | Correções: tipos e lógica pura (3.1), persistência e lista de pendências (3.2/3.5), sem editor |
| 8 | Progresso oculto até a Etapa 6 |
| 9 | Interface em GB decimal |

## Diagnóstico da biblioteca atual (agregado, sem nomes)
- Estrutura 100% regular: `Raiz / Curso / Módulo / Aula.mp4` (todos os vídeos na profundidade 3).
- Cursos `NN - Título` com ou sem sufixo `(Nh)`; números com 2 repetições; alguns nomes
  possivelmente truncados na origem.
- Módulos `Mod MM - Título` ou `Mod CC.MM - Título` (CC = número do curso).
- Aulas `M.A - Título` ou `CC.MM.AA - Título`; prefixo sempre coerente com o módulo.
- Ordem alfabética ≠ numérica em ~11% dos módulos (`1.10` antes de `1.2`): ordenação numérica.
- Lacunas na numeração em ~77% dos módulos (atividades não-vídeo da plataforma original).
- Alguns nomes em Unicode NFD (acentos decompostos).
- Praticamente sem materiais além de vídeos; 1 pasta auxiliar sem mídia.

## Arquitetura (3.1 implementada)
`crates/catalog` — lógica pura (sem rede, banco ou Tauri):

| Módulo | Papel |
|---|---|
| `model` | Tipos: `Item` (entrada), `Node` (saída), `Role`, `Reason` (+ severidade), `Band`, `Override`, `Classification` |
| `normalize` | NFC, comparação sem acentos, chave de ordenação natural (só em campos derivados) |
| `parse` | Leitura de nomes em níveis: comprovado → alternativo → sem número |
| `classify` | Estrutura, materiais, verificações entre irmãos, faixas, correções, ordem |

`classify(root_id, items, overrides) → Classification` — mesma entrada (em qualquer ordem) +
mesmas correções + mesma `RULES_VERSION` ⇒ resultado idêntico. Um nó por item de entrada: nada é
descartado. A entrada nunca é modificada.

## Papéis
| Papel | Quando |
|---|---|
| `root` | Pasta escolhida como biblioteca |
| `collection` | Pasta que agrupa cursos (vídeos a ≥3 níveis, nome não é de curso, maioria dos filhos parece curso) |
| `course` | Pasta sob raiz/coleção com vídeos a 1–2 níveis (ou nome no padrão comprovado) |
| `module` | Subpasta de curso/módulo **que contém vídeos** (aninhado → `NESTED_MODULE`) |
| `lesson` | Vídeo dentro de curso/módulo |
| `material_group` | Subpasta **sem vídeos** com arquivos (materiais/slides/recursos/exercícios… → `MATERIALS_FOLDER`; outro nome → `AMBIGUOUS_PARENT`). **Nunca conta como módulo.** Pasta com nome de materiais **que contém vídeos** é módulo. |
| `material` | Arquivo não-vídeo de tipo conhecido |
| `ignored` | Pasta sem mídia (`NO_MEDIA`) ou vazia (`EMPTY_FOLDER`); oculta |
| `unknown` | Atalho, tipo desconhecido, vídeo fora de curso, item sem caminho até a raiz; oculto |

## Níveis de padrão
- **Comprovado** (`PATTERN_PROVEN`) — observado na biblioteca atual; testado primeiro:
  curso `NN - Título( (Nh))?`, módulo `Mod (CC.)?MM - Título`, aula `M.A - Título` / `CC.MM.AA - Título`
  (separador exatamente `" - "`).
- **Alternativo** (`PATTERN_ALTERNATIVE`) — só se o comprovado falhar: `[NN] Título`, `Curso N - …`,
  `NN_Título`, `Módulo/Seção/Capítulo/Unidade/Parte N`, `Aula N - …`, `S01E02 - …`, `N.N.N.N - …`.
- **Sem número** (`UNNUMBERED_NATURAL_ORDER`) — ordem natural pelo título.
- A conferência de prefixo aula × módulo (`NUMBER_MATCH` / `NUMBER_PREFIX_MISMATCH`) só se aplica
  ao padrão comprovado.

## Motivos (códigos estáveis — nunca renomear)
| Severidade | Códigos |
|---|---|
| Positivo | `STRUCTURE_MATCH`, `PATTERN_PROVEN`, `NUMBER_MATCH`, `ATTACHED_BY_BASENAME`, `MATERIALS_FOLDER`, `OVERRIDE_APPLIED` |
| Informativo | `NUMBER_GAP`, `DUPLICATE_NUMBER_TIEBREAK`, `DECLARED_HOURS`, `TITLE_POSSIBLY_TRUNCATED`, `NFC_NORMALIZED`, `TAG_CHALLENGE`, `TAG_PROJECT`, `TAG_EXERCISE` |
| Alerta | `PATTERN_ALTERNATIVE`, `UNNUMBERED_NATURAL_ORDER`, `MIXED_NUMBERING_IN_PARENT`, `NESTED_MODULE`, `COURSE_WITHOUT_MODULES`, `LESSON_OUTSIDE_MODULE`, `COLLECTION_LEVEL`, `ATTACHED_BY_NUMBER`, `MATERIAL_FOLDER_LEVEL` |
| Bloqueio | `NO_MEDIA`, `EMPTY_FOLDER`, `NUMBER_PREFIX_MISMATCH`, `AMBIGUOUS_PARENT`, `AMBIGUOUS_ATTACHMENT`, `UNKNOWN_EXTENSION`, `SHORTCUT_NOT_FOLLOWED`, `UNEXPECTED_DEPTH` |

## Faixas de confiança (sem sobreposição, derivadas só dos códigos)
| Faixa | Valor | Regra |
|---|---|---|
| Baixa | 0,35 | Qualquer bloqueio → `review = pending` |
| Média | 0,75 | Sem bloqueio e não atende à regra de alta do papel |
| Alta | 0,95 | Ver tabela por papel; nenhum alerta |

| Papel | Pode ser alta quando |
|---|---|
| `course`, `module` | `STRUCTURE_MATCH` + `PATTERN_PROVEN` |
| `lesson` | `STRUCTURE_MATCH` + `PATTERN_PROVEN` + `NUMBER_MATCH` |
| `material` | `ATTACHED_BY_BASENAME` (nome-base único na mesma pasta) |
| `root` | sempre (sem alertas) |
| `collection`, `material_group` | **nunca** (no máximo média) |
| `ignored`, `unknown` | **nunca** (sempre baixa e pendente) |

Itens com correção manual aplicada: `review = overridden`, faixa alta, `OVERRIDE_APPLIED`.

## Associação de materiais
Para um arquivo não-vídeo F na pasta P:
1. Candidatas: **somente aulas cujo vídeo está na mesma pasta P** (nunca pastas irmãs ou acima).
2. Nome-base igual (sem extensão, sem acento, minúsculas, espaços colapsados; legendas sem sufixo de
   idioma) → 1 candidata: anexa (`ATTACHED_BY_BASENAME`); >1: `AMBIGUOUS_ATTACHMENT`.
3. Sem nome-base: numeração **exatamente igual** → 1 candidata: anexa (`ATTACHED_BY_NUMBER`, média);
   >1: `AMBIGUOUS_ATTACHMENT`.
4. Sem candidatas: material do nível (`MATERIAL_FOLDER_LEVEL`) se P é curso/módulo/grupo de
   materiais reconhecido; caso contrário `AMBIGUOUS_PARENT` (pendente).
5. Legenda sem aula correspondente → pendente.
6. Anexos ficam como filhos lógicos da aula (`attached_to` = aula).

## Correções manuais (tipos e precedência)
`Override { drive_id, field }`, `field ∈ { role, parent, title, hidden, position }`.
- Ordem canônica de aplicação: por `drive_id`, depois `role → parent → title → hidden → position`.
- `role` entra **na construção da estrutura** (ex.: pasta marcada como curso → filhos viram módulos/aulas).
- `parent` respeita pais compatíveis por papel e recusa ciclos.
- Item ausente → correção **órfã** (preservada; reaplicada quando o item voltar).
- Correção inválida → recusada com motivo; nunca aplicada parcialmente.
- Nova versão das regras não apaga correções: elas são entrada do classificador.

## Recuperação (Etapa 3.2)
- `classification_state` por raiz: versão das regras, sincronização classificada, última correção.
- Catálogo desatualizado ⇔ sincronização bem-sucedida mais nova, versão de regras diferente ou
  correção mais nova → reclassificar (local, sem requisições ao Drive) após sincronizar e **ao abrir**.
- Execuções em `classification_runs`; `running` órfã vira `interrupted` na abertura.
- Falha: rollback; catálogo anterior permanece; sincronização concluída nunca é afetada.
- Navegação cruza com `drive_items` não removidos.

## Persistência (3.2 implementada)
Migração **v3** (`0003_classification.sql`), transacional, com backup automático; nenhuma tabela
anterior é alterada.

| Tabela | Conteúdo | Chave / integridade |
|---|---|---|
| `catalog_nodes` | Papel, pai lógico, título limpo, numeração, posição, horas declaradas, marcadores, tipo de material, anexo, oculto, faixa, motivos (JSON), revisão | `(root_id, drive_id)`; FK para `drive_items(root_id, drive_id)` |
| `catalog_overrides` | Correções (`role`, `parent`, `title`, `hidden`, `position`) com valor JSON | `(root_id, drive_id, field)`; **sem** FK para `drive_items` (sobrevive à remoção do item) |
| `classification_state` | Versão das regras, sincronização classificada, impressão digital das correções | `root_id` |
| `classification_runs` | Gatilho (`after_sync`/`startup`/`manual`), status (`running`/`success`/`failed`/`interrupted`), duração, contagens por papel, pendentes, diferenças, correções aplicadas/órfãs/recusadas, erro | `id` |

Não são armazenados: confiança numérica (vem da faixa), curso de cada nó (vem da árvore), chave
de ordenação (vem do título), estado de órfã (calculado a cada execução).

**Fluxo** (`Store::classify_root`, 100% local): registra `running` → lê `drive_items` ativos e
correções → `estudos_catalog::classify` → **uma transação** aplica a diferença em `catalog_nodes`
(insere/atualiza/remove por `drive_id`), grava `classification_state` e encerra como `success`.
Erro → rollback, execução `failed`, catálogo anterior intacto. Uma trava serializa classificações.

**Catálogo desatualizado** (`classification_staleness`): sincronização confirmada mais nova que a
classificada, `RULES_VERSION` diferente ou impressão digital das correções diferente (detecta
inclusão, alteração e remoção).

**Integração no app:** após `sync` com sucesso → classificação local (thread de bloqueio, sem rede)
→ evento `catalog://classified`; falha só é registrada e logada — o evento `sync://finished`
continua `ok: true`. Na abertura: `running` → `interrupted` e, se desatualizado, reclassifica em
segundo plano. O motor `crates/sync` não foi alterado.

**Leitura segura:** `Store::catalog_nodes` cruza com `drive_items` não removidos — item removido do
Drive nunca aparece, mesmo com o catálogo desatualizado.

**Logs:** contagens, duração, versão das regras, status e erro; sem títulos, IDs ou credenciais.

## Validação com a biblioteca real (3.3) — somente números agregados
Banco real migrado v2 → v3 pelo fluxo normal do app (com rede; única requisição: identidade
`about` ao conectar a conta). Backup automático `xandynflix.bak-v2` criado e íntegro; cópia
independente prévia em `manual-backups/` (com data/hora). Nenhuma sincronização, listagem ou
alteração no Drive.

| Indicador | Resultado | Referência (Etapa 2) |
|---|---:|---:|
| Raízes | 1 | 1 |
| Cursos | 81 (100% alta) | 81 pastas com vídeos |
| Módulos | 422 (100% alta) | — |
| Aulas | 1.613 (100% alta, todas com `NUMBER_MATCH`) | 1.613 vídeos |
| Materiais / grupos / coleções / desconhecidos | 1 / 0 / 0 / 0 | 1 `.txt` |
| Ignorados | 1 (pasta auxiliar, oculta) | — |
| Pendentes | 2 (`NO_MEDIA`, `AMBIGUOUS_PARENT`) | — |
| Itens ativos / removidos | 2.119 / 2 | 2.119 / 2 |
| Duração / tamanho das aulas | 239,2 h / 80,41 GB | 239,2 h / 80,41 GB |
| Correções aplicadas / órfãs | 0 / 0 | — |
| Classificação | 167 ms; reexecução: 0 alterações (118 ms) | — |

Verificações: `integrity_check` ok; 0 violações de FK; 0 nós duplicados; 0 nós de itens
removidos; 0 itens ativos sem nó; hierarquia curso→raiz, módulo→curso, aula→módulo; ordem
numérica em todos os níveis (inclui os 48 módulos em que a ordem alfabética divergia); títulos sem
numeração residual nem "(Nh)"; nomes originais intactos; estado = última sincronização, regras v1.

Motivos informativos: `NUMBER_GAP` 325 módulos, `DECLARED_HOURS` 43, `TITLE_POSSIBLY_TRUNCATED` 12,
`NFC_NORMALIZED` 12, `DUPLICATE_NUMBER_TIEBREAK` 2.

**Achado (proposta, não aplicada):** marcadores `project` (41) e `exercise` (1) com provável alta
taxa de falso positivo — em 37/41 casos "projeto" vem após artigo/preposição ("o/do projeto",
sentido de código-fonte); "quiz" idem. `challenge` (17) parece legítimo. Marcadores não afetam papel
nem faixa. Proposta para `RULES_VERSION = 2`: `project` só quando "projeto" é a 1ª palavra ou forma
"projeto final/prático/integrador"; `exercise` por "quiz" só como 1ª palavra.

**Pendente:** teste do modo offline real (app sem rede) — validado só com backend simulado.

## Navegação do catálogo (3.4 implementada)
- **Regras v2 dos marcadores** (`RULES_VERSION = 2`): `project` só com "projeto" como 1ª palavra ou
  "projeto final/prático/integrador"; `exercise` por "quiz" só como 1ª palavra. Papel, hierarquia e
  faixa inalterados. Banco real reclassificado localmente: 38 nós atualizados (só marcadores),
  `project` 41 → 4, `exercise` 1 → 0.
- **Consultas de leitura** (`store::catalog_view`): `catalog_courses`, `catalog_course`,
  `drive_browse`. Sempre cruzam com `drive_items` ativos; ocultos (e subárvore) e materiais
  pendentes ficam de fora; ordem = `position` do catálogo.
- **IPC** (`commands/catalog.rs`): `catalog_courses`, `catalog_course`, `drive_structure` — leitura
  do banco local, sem requisições ao Drive.
- **Interface**: biblioteca de cursos (busca sem acento/maiúsculas, filtro por duração, ordenação
  número/nome/duração, estados de carregamento, vazio e erro; estado na URL para voltar sem perder
  contexto); página do curso (módulos sanfonados, aulas em ordem do catálogo com número, duração e
  marcadores, anexos e materiais; sem reprodução); estrutura original do Drive (nomes originais,
  somente leitura). Tamanhos em GB decimal (padrão do cache: 2 GB = 2·10⁹ bytes).
- **Bug real encontrado na validação visual**: `useEffect(() => el.scrollTo(...))` derrubava a
  árvore React no WebView2 (no Chromium atual `scrollTo` devolve Promise). Corrigido; o ambiente de
  testes agora imita esse comportamento (regressão comprovada).

## Revisão de pendências (3.5 implementada) — somente consulta
- `Store::catalog_pending`: nós `review = 'pending'` com item ativo no Drive (removidos nunca
  aparecem), com tipo, título, nome original, códigos de motivo, faixa, localização (nomes
  originais das pastas) e pasta para abrir na estrutura do Drive.
- Categorias derivadas **somente** dos códigos de bloqueio existentes (prioridade fixa):

| Categoria | Códigos |
|---|---|
| `unknown` — Itens desconhecidos | `UNKNOWN_EXTENSION`, `SHORTCUT_NOT_FOLLOWED` |
| `empty_or_aux` — Pastas vazias ou auxiliares | `NO_MEDIA`, `EMPTY_FOLDER` |
| `material` — Materiais sem associação segura | `AMBIGUOUS_ATTACHMENT`; `AMBIGUOUS_PARENT` em material |
| `structure` — Estruturas ambíguas | `AMBIGUOUS_PARENT` (demais), `UNEXPECTED_DEPTH` |
| `numbering` — Numeração incompatível | `NUMBER_PREFIX_MISMATCH` |

  Padrões de nome não reconhecidos são **alertas** (faixa média) e não geram pendência — por isso
  não há categoria para eles.
- Interface: rota `/revisao`, item "Revisão" na barra lateral com contagem, motivos em linguagem
  simples, confiança, caminho e link para a estrutura do Drive. Estado vazio ("Tudo classificado") e
  de erro. Nenhuma ação de edição, exclusão ou reprodução.
- Biblioteca real: **2 pendências** (1 pasta auxiliar sem mídia, 1 arquivo de texto nela).

## Subetapas
| Subetapa | Escopo |
|---|---|
| **3.1** ✅ | Crate `catalog` pura + testes (este documento) |
| **3.2** ✅ | Migração v3 (`catalog_nodes`, `catalog_overrides`, `classification_state`, `classification_runs`), aplicação atômica, disparo e recuperação |
| **3.3** ✅ | Validação nos dados reais (resultado agregado acima) |
| **3.4** ✅ | Navegação: comandos IPC, cursos, página do curso, estrutura do Drive, GB decimal |
| **3.5** ✅ | Lista de pendências (somente consulta) |

## Testes da 3.1
- Unitários: NFC/ordem natural; padrões de curso/módulo/aula/materiais/marcadores.
- Integração (fixtures fictícias): biblioteca sintética no formato real (100% alta em
  curso/módulo/aula), snapshot de referência, títulos e metadados, ordem `1.2 < 1.10`, originais
  intactos, determinismo com entradas embaralhadas, idempotência, faixas objetivas, estruturas
  irregulares, materiais, renomear/mover, correções e papel forçado.
- Snapshot: `crates/catalog/tests/snapshots/synthetic_library.json`. Mudou intencionalmente →
  incrementar `RULES_VERSION` e regenerar com `UPDATE_SNAPSHOT=1`.
