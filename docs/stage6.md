# Etapa 6 — Progresso, tempo de estudo e gamificação

> Documento escrito **depois** da implementação, a partir do código, dos comentários de cabeçalho
> dos módulos e dos testes presentes no repositório em 30/11/2026. Diferente das Etapas 0–5, não
> houve um `stage6-plan.md` versionado. Onde o código cita uma "definição N" ou "decisão N" de uma
> lista aprovada que não está no repositório, isso é dito explicitamente — nada foi reconstruído.
>
> Estado no Git: **implementado e testado, ainda não commitado** (arquivos modificados e não
> rastreados no momento desta documentação).

## Subetapas (identificadas pelos comentários do código)

| Subetapa | Conteúdo | Onde |
|---|---|---|
| 6.1 | Persistência: migração v4, ingestão de pulsos, sessões | `crates/store/src/progress.rs`, `migrations/0004_progress.sql`, `tests/progress.rs` |
| 6.2 | Regras puras (tempo, conclusão, XP, nível, sequência, conquistas) e o reporter do player | `crates/store/src/study_time.rs`, `gamification.rs`, `src/features/player/progressReporter.ts` |
| 6.3 | Progresso na interface: barras, "Continuar", retomada no player | `src/features/progress/progress.ts`, `src/components/ui/ProgressBar.tsx`, hero e página do curso |
| 6.4 | Gamificação na interface: widget de estudo, página Progresso, avisos | `src/features/progress/*` |
| 6.5 | Mecanismo de capas definitivas por código XF | `src/features/catalog/covers.ts`, `cover-focus.ts`, `src/covers/README.md`, `docs/covers.md` |
| 6.6 | Janela minimizada não conta tempo de estudo | `src/lib/windowState.ts` |

## Decisões arquiteturais (sustentadas pelo código)

1. **Backend é a única fonte da verdade.** O player só informa o estado *real* da reprodução em
   pulsos; tempo, XP, conclusão, metas e conquistas são calculados em `estudos-store`
   (`progress.rs`). A interface não calcula números de progresso.
2. **Relógio sempre do backend.** O pulso não traz horário; da interface vêm apenas o estado da
   reprodução e o fuso (`getTimezoneOffset`). Fuso impossível é tratado como UTC (`sane_offset`).
3. **Pulsos idempotentes.** Cada abertura de aula é uma sessão; os pulsos trazem sequência
   crescente. Pulso repetido ou fora de ordem é ignorado.
4. **Nunca inventar tempo.** Só se credita tempo entre dois pulsos consecutivos aceitos em que o
   anterior dizia "tocando" e o intervalo é ≤ 30 s (`PULSE_MAX_GAP_MS`). Suspensão, travamento,
   app fechado ou mudança de relógio não geram crédito. Fechamento abrupto perde no máximo o
   último intervalo (~15 s).
5. **Trecho assistido precisa ser plausível.** Um trecho de vídeo só conta se couber no tempo real
   creditado × velocidade máxima (2×) + folga de 2 s. Saltos manuais nunca viram trecho assistido.
6. **Conclusão por cobertura real:** a aula conclui com ≥ 90% da duração efetivamente tocada
   (união dos trechos). Pular para o fim não conclui.
7. **Dia lógico vira às 04:00 locais.** Sessões que atravessam a virada são divididas entre os dois
   dias.
8. **Uma transação por pulso:** ou tudo é gravado, ou nada. A verificação de módulo/curso concluído
   roda logo depois e é idempotente.
9. **XP de eventos pago uma única vez** por chave única em `xp_events`
   (`goal:<dia>`, `lesson:<raiz>:<aula>`, `module:…`, `course:…`). O XP por minuto não é gravado
   linha a linha: é derivado do tempo total.
10. **Progresso por biblioteca** (`root_id`): trocar de pasta não mistura progresso. O tempo
    diário (`daily_activity`) é do usuário e soma todas as bibliotecas.
11. **Janela minimizada não conta** (6.6). No WebView2, minimizar não muda
    `document.visibilityState` (comentário registra validação no app real); por isso o estado vem
    de `isMinimized`/`isVisible` da janela do Tauri, com verificação periódica.
12. **Capas só por código** (6.5): arquivos `src/covers/xf-NNN.webp`, nunca título nem id do Drive.
    Sem capa → bloco neutro; a imagem provisória de terceiros (`assets/`, fora do git) só é usada
    enquanto nenhuma capa definitiva existir.
13. **Cursos com número repetido** recebem `ordinal` calculado no backend (`catalog_view.rs`): o 2º
    curso "31" vira XF-031B, com capa e categoria próprias.

## Regras de gamificação (constantes em `gamification.rs` / `study_time.rs`)

| Regra | Valor |
|---|---|
| Meta diária | 60 min de vídeo tocando (`DAILY_GOAL_MS`) |
| XP por tempo | 1 XP por minuto inteiro assistido |
| XP por evento | meta do dia 30 · aula 10 · módulo 50 · curso 200 (sem multiplicador) |
| Nível | nível L exige 100·(L−1)·L/2 XP acumulado (2 → 100, 3 → 300, 4 → 600) |
| Sequência | dias lógicos consecutivos com ≥ 60 min; o dia atual fica "em risco" até bater a meta |
| Conquistas (18) | primeira aula; primeiro curso; sequência de 3/7/30/100 dias; 10/50/100 horas; primeiro módulo em cada uma das 9 categorias |
| Categorias | tabela fixa por **número** do curso (sem títulos): programação, IA, cibersegurança, banco de dados, DevOps, web, ferramentas, design, mobile |
| Retenção de sessões | sessões sem pulso há 7 dias são descartadas (o tempo já foi creditado) |

Os comentários citam "definição 6" (meta), "definição 9" (90%) e "decisão 2" (janela visível sem
foco conta como visível). A lista numerada original **não está no repositório**.

## Banco de dados — migração v4 (`0004_progress.sql`)

| Tabela | Conteúdo |
|---|---|
| `watch_sessions` | uma sessão por abertura de aula: última sequência, último estado, tempo creditado |
| `lesson_progress` | por (biblioteca, aula): posição, duração, trechos tocados (JSON validado), cobertura, tempo, conclusão |
| `daily_activity` | tempo por dia lógico e instante em que a meta foi batida |
| `xp_events` | XP de eventos com chave única (idempotência) |
| `achievements` | conquistas desbloqueadas, uma vez cada |

Restrições `CHECK` protegem contra dados inválidos (tempos negativos, JSON inválido, datas fora do
formato). A atualização v3 → v4 segue a regra da Etapa 1: backup antes de migrar, migração em
transação (`upgrade_v3_to_v4_backs_up_and_keeps_data`).

## Comandos IPC novos (`src-tauri/src/commands/progress.rs`)

`progress_pulse`, `progress_course`, `progress_lesson`, `progress_overview`, `progress_last`,
`progress_study`. Erros de entrada inconsistente (aula fora do curso, sessão de outra aula) usam o
novo código `invalid` (`StoreError::Invalid` → `CmdError`).

## Interface

- **Player:** `progressReporter.ts` envia pulsos a cada 15 s enquanto toca e a cada mudança de
  estado (tocar, pausar, carregando, erro, janela oculta, fim, salto, troca de aula, saída).
  Retoma da posição salva, exceto antes de 5 s ou nos últimos 15 s da aula
  (`RESUME_MIN_S`, `RESUME_END_MARGIN_S`).
- **Início:** o hero passa a "Continuar assistindo" com barras de aula e de curso.
- **Biblioteca e curso:** barras de progresso, selo de concluído, "Continuar curso"/"Assistir de novo".
- **Widget de estudo** na barra lateral e **página Progresso** (meta, sequência, nível, últimos 14
  dias, conquistas). Avisos de XP/conquistas em região `aria-live`, dispensáveis.
- Sem dados, nada aparece: os testes verificam que nenhuma porcentagem é inventada.

## Critérios de aceitação (expressos como testes automatizados)

Não há lista formal de aceite versionada para esta etapa. Os critérios verificáveis são os testes:

| Suíte | Testes | Exemplos do que garante |
|---|---|---|
| `crates/store/tests/progress.rs` | 11 | upgrade v3→v4 com backup; pulso duplicado/fora de ordem não muda nada; descontinuidade e mudança de relógio não creditam; sessão às 04:00 dividida entre dias; XP e conquistas pagos uma vez; progresso sobrevive a reabrir |
| `crates/store/tests/gamification.rs` | 13 | conclusão a 90% uma vez; pular para o fim não conclui; 2× conta tempo real; buffering/pausa/fechamento abrupto não somam; meta paga uma vez por dia; sequência em risco e quebra; ordinais de números repetidos |
| testes unitários em `study_time.rs` / `gamification.rs` | 15 | virada às 04:00, fuso saneado, união de intervalos, níveis, categorias |
| `src/features/player/progress-reporter.test.tsx` | 15 | quando o player pulsa; saltos fecham o trecho; minimizado não conta; ordem dos pulsos com respostas lentas |
| `src/features/progress/progress-ui.test.tsx` | 19 | ordem das aulas, "Continuar", retomada, barras, hero, nada inventado sem histórico |
| `src/features/progress/gamification-ui.test.tsx` | 14 | widget, página Progresso, avisos, estados de erro |
| `src/lib/windowState.test.ts` | 3 | minimizar/restaurar e janela oculta |
| `src/features/catalog/covers*.test.tsx` | — | nomes de capa válidos, limite de tamanho, fallback em clone limpo |

Resultado em 30/11/2026 (árvore de trabalho): `cargo test --workspace` 138/138 e `npm test`
219/219 (contagens totais do projeto, não só desta etapa).

## Limitações conhecidas

- **Capas definitivas ausentes:** `src/covers/` só tem o README; o mecanismo existe, as imagens não.
- **Sem documento de plano/aceite** desta etapa e sem a lista numerada de definições citada no código.
- A detecção de janela minimizada depende do comportamento do WebView2 observado no Windows.
- Metas, valores de XP e conquistas são constantes no código (não configuráveis pelo usuário).
- Progresso é local à máquina: não há sincronização entre computadores.
