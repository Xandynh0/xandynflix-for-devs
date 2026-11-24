# Etapa 2 — Seleção da biblioteca e sincronização (somente leitura)

Objetivo: escolher a pasta da biblioteca no Meu Drive, sincronizar estrutura e metadados para o
SQLite e identificar as pastas com vídeos — sem baixar vídeos e sem alterar nada no Drive.

## Decisões aprovadas
- Uma raiz; seletor apenas no **Meu Drive**; sincronização **manual**.
- Tela inicial mostra as **pastas de primeiro nível que contêm vídeos** (estrutura crua; classificação
  de cursos é da Etapa 3).
- Trocar de pasta **desativa** a raiz anterior e **preserva** o catálogo dela (recuperável ao
  escolher a mesma pasta de novo).

## Arquitetura
| Peça | Papel |
|---|---|
| `crates/sync` (novo) | Motor: sincronização completa e incremental, aplicação de mudanças, progresso, cancelamento |
| `crates/store` — migração v2 + `catalog.rs` | `library_roots`, `drive_items`, `sync_state`, `sync_runs`; `commit_sync` atômico |
| `crates/core::drive` (aditivo) | `list_folders`, `start_page_token`, `list_changes`, contador de requisições, nova tentativa quando a conexão cai no meio do corpo JSON |
| `src-tauri/commands/library.rs` | Comandos `library_*` / `sync_*`; eventos `sync://progress` e `sync://finished` |
| `src/features/library` | Seletor de pastas, painel de progresso/resultado, seção Biblioteca, histórico |
| `crates/stage0` — `sync` | Testes reais pelo terminal num banco de teste separado |

Desvio do plano: a área temporária da sincronização ficou **em memória** (não numa tabela
`sync_staging`). O efeito é o mesmo — nada é gravado antes da confirmação — com menos código.

## Consistência
- **Completa:** obtém o marcador T0 **antes** de varrer → varre a árvore para a memória → lê todas as
  mudanças desde T0 (o que mudou *durante* a varredura) e as aplica → obtém T1 → confirma catálogo
  + T1 + execução **numa única transação**.
- **Incremental:** catálogo confirmado + marcador salvo → todas as páginas de mudanças → aplica em
  memória (varrendo subárvores de pastas que entraram) → mesma confirmação atômica.
- **Falha ou cancelamento** antes da confirmação: catálogo e marcador permanecem; execução fica
  `failed`/`cancelled`. O marcador só avança junto com um catálogo confirmado.
- App fechado no meio: na abertura, execuções `running` viram `interrupted`.
- Marcador recusado pelo Drive → sincronização completa automática (com nota no histórico).

## Semântica da Changes API (documentação oficial + tratamento robusto)
| Ponto | Documentado | Tratamento |
|---|---|---|
| `newStartPageToken` só na última página; marcadores não expiram | Sim | Só confirma ao chegar à última página |
| `removed=true` por exclusão ou perda de acesso, sem `file` | Sim | Remove item **e subárvore** |
| Lixeira gera `removed` ou `trashed=true`? | Não | Ambos tratados como remoção da subárvore |
| Descendentes de pasta movida/enviada à lixeira geram mudanças? | Não | Não dependemos disso: subárvore removida ou varrida pelo app |
| `file` traz o estado atual | Indicado ("current state") | Última mudança de cada arquivo prevalece |
| Um único pai por arquivo | Sim | Hierarquia por `parent_drive_id` |

Observado no teste real: enviar uma pasta com subpasta para a lixeira gerou **2 mudanças**
(pasta e subpasta).

## Metadados: fornecidos pelo Drive × calculados
- **Do Drive:** id, nome, mimeType, pai, tamanho (ausente em pastas e atalhos), md5 e headRevisionId
  (só binários), modifiedTime, extensão (só binários), duração/largura/altura (`videoMediaMetadata`,
  pode demorar após upload), canDownload, alvo de atalho.
- **Calculados:** `kind` (pasta, vídeo, pdf...), totais, agregados por pasta, caminhos (por consulta
  recursiva, não armazenados).

## Reconciliação com a Etapa 0
2.119 itens = 1 raiz + 504 subpastas + 1.614 arquivos; 1.614 = 1.613 vídeos + 1 `.txt`.
"74,89 GB" da Etapa 0 eram **GiB**: 80.408.715.830 bytes = **80,41 GB** decimais. 82 pastas de
primeiro nível, 81 com vídeos; 239,2 h.

## Testes automatizados
| Suíte | Qtde | Destaques |
|---|---:|---|
| `estudos-sync` (Drive simulado com estado) | 12 | árvore exata com paginação; idempotência; renomear/mover/adicionar/alterar/lixeira/excluir; pastas entrando e saindo com subárvore; lixeira com e sem mudanças dos descendentes; **mudanças durante a varredura completa**; falhas temporárias (429, 5xx, 401, queda no corpo); falha definitiva e cancelamento preservam catálogo e marcador; marcador recusado → completa; raiz na lixeira; **invariante com operações aleatórias (3 sementes × 25 rodadas): incremental = completa do zero** |
| `estudos-store` | 13 | migração v1→v2 com backup; commit com diferenças/remoção lógica/restauração; commit recusado fora de execução ativa; troca de raiz preservando e reativando; execuções interrompidas |
| `xandynflix` (Rust) | 3 | contrato JSON Rust↔TypeScript; **marcador não vai para a interface** |
| Vitest | 14 | seletor, confirmação, progresso, cancelamento, erro e nova tentativa, troca de pasta preservando dados, histórico |
| Regressão das Etapas 0 e 1 | — | proxy, cache, store, fluxo de autenticação |

## Testes reais (somente a pasta da biblioteca; Drive só lido)
| # | Teste | Resultado |
|---|---|---|
| 1 | Completa (CLI, banco de teste) | 3,9 s, 25 req., 2.119 itens, **IDs idênticos à Etapa 0** |
| 2 | Incremental sem mudanças | 1 req., 0 alterações |
| 3 | Cancelamento no meio da completa | parou em 1,6 s; marcador inalterado; `cancelled` |
| 4 | Token inválido forçado | 401 → renovação → sucesso (+1 req.) |
| 5 | Migração do banco real v1→v2 | backup `xandynflix.bak-v1` criado; conta preservada |
| 6 | Interface: escolher pasta + completa | 3,5 s, 25 req., 2.119 itens |
| 7 | Interface: criar `zz-teste-sync/sub` | incremental: **+2**, 2 req. |
| 8 | Interface: renomear para `zz-teste-renomeada` | incremental: **1 atualizado**, sem duplicata |
| 9 | Interface: pasta na lixeira | incremental: **2 removidos** (lógico), 1 req. |
| 10 | Estado final | 2.119 ativos com IDs idênticos à Etapa 0 + 2 removidos preservados |

Observação: duas incrementais (nº 2 e nº 4 no banco do app) não viram mudanças porque rodaram antes
de a alteração existir ou de o Drive publicá-la; a seguinte detectou corretamente.

## Limitações e pendências
- Queda de rede (Wi-Fi desligado) durante uma sincronização real: validada só no Drive simulado.
- "Compartilhados comigo" e drives compartilhados: fora do escopo (decisão).
- Atalhos são registrados, não seguidos (a biblioteca tem 0).
- Inspeção de codecs fora da sincronização (usa só metadados do Drive).
- Cartões da tela inicial não abrem; navegação curso → módulo → aula fica para as próximas etapas.
- Pendências da Etapa 1 continuam: revogar a autorização no Google ao desconectar, modo offline
  real, importação do `client_secret.json` pela interface com backend real.
