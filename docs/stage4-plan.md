# Etapa 4 — Player e experiência de reprodução (plano aprovado para revisão)

Situação: **4.1–4.4 aprovadas; 4.5 (validação final) concluída — aguardando revisão e o commit único.** Cada subetapa (4.1 … 4.5) começa só com
aprovação específica. Commit único ao fim da 4.5, após aprovação; sem push.

Dados agregados da biblioteca real (leitura somente, sem títulos/IDs): 1.613 vídeos MP4
H.264/AAC, todos 1280×720 (16:9), duração 31 s – 41 min (média ~9 min), 3 MB – 394 MB,
`md5Checksum` presente em 100% deles; 1 material (o `.txt` pendente).

## 1. Decisões consolidadas

| # | Decisão |
|---|---|
| D1 | Player em tela própria (`#/assistir/:courseId/:lessonId`), dentro do AuthGate e **fora** do AppShell (sem barra lateral). |
| D2 | Ao terminar a aula: painel com botão **"Próxima aula"** (e "Voltar ao curso"). **Sem avanço automático**, sem contagem regressiva. Na última aula: "Fim do curso". |
| D3 | Volume, mudo e velocidade persistem entre sessões em `settings` (chave `player_prefs`, JSON validado: volume 0–1, rate ∈ {0,5; 0,75; 1; 1,25; 1,5; 1,75; 2}). Sem migração. Não é progresso. |
| D4 | Materiais da aula/módulo/curso **apenas listados** no player. Sem abrir, sem link externo. |
| D5 | Um único commit ao fim da 4.5, após aprovação. Sem commits intermediários, sem push. |
| — | Fora da Etapa 4: histórico, % de conclusão, retomar de onde parou entre sessões, progresso, XP/níveis/conquistas (Etapa 6; a Etapa 5 passou a ser a identidade visual); legendas, faixas de áudio, PiP, pré-carregamento da próxima aula, visualizador de PDF. |

## 2. Diagnóstico da arquitetura atual (resumo)

Reutilizado sem reescrita: proxy (`crates/core/src/proxy.rs`), parser de Range, cache LRU em
blocos de 2 MiB (`cache.rs`), renovação de token após 401 (`drive.rs`/`auth.rs`), retomada de
queda no meio do trecho, catálogo (`catalog_course`), componentes de UI, tokens, backend
simulado, roteiro CDP de validação.

Lacunas encontradas no código:

1. O proxy serve **qualquer** arquivo da conta (não consulta a biblioteca).
2. `files.get` a cada abertura (cache de 10 min em memória). Sem rede, nem trechos em cache tocam.
3. Sem rede, uma leitura não cacheada demora **minutos** para falhar: `send()` tenta 7 vezes
   (backoff até 16 s + timeout de conexão de 10 s por tentativa) e o `range_stream` ainda retoma
   até 5 vezes. O player ficaria "carregando" sem resposta.
4. IDs do Drive no log (`warn` "metadados de {id}", `debug` de cada Range).
5. `Access-Control-Allow-Origin: *` em todas as respostas e rota `/stats` sempre ativa.
6. O `<video>` só expõe `MediaError.code`; a causa real (401/403/404/rede) fica no proxy.
7. Reconexão recria o proxy (nova porta e chave) → a URL do vídeo muda.
8. Não há comando de reprodução nem rota/componente de player.

## 3. Consistência do cache (cuidado 1) — implementado na 4.1

### Investigação (24/11/2026, `stage0 version-probe`, 2 aulas reais, só leitura)
Saída apenas com nomes de cabeçalhos e booleanos (`stage0-out/version-probe.json`, ignorado pelo git).

| Pergunta | Resultado |
|---|---|
| O download normal (`files/{id}?alt=media`) traz identificador de versão? | **Não.** Sem `ETag`, `X-Goog-Hash`, `X-Goog-Generation`, `Last-Modified` ou `Content-MD5`. Só `X-GUploader-UploadID` (não relacionado ao md5 nem à revisão). |
| O download por revisão (`files/{id}/revisions/{headRevisionId}?alt=media`) aceita Range? | **Sim**, 206 com `Content-Range`. |
| Os bytes são os mesmos? | **Sim**: início e meio do arquivo idênticos aos do download normal; arquivo pequeno baixado inteiro pela revisão tem **md5 = `md5Checksum`**. |
| Metadados da revisão | md5 e tamanho iguais aos do arquivo; `keepForever = true` nas duas amostras. |
| Latência | Igual ao download normal (1º byte ~0,7–1,5 s nas duas rotas). |
| Revisão inexistente | 404 `notFound`. |

Conclusão: comparar tamanho (ou qualquer cabeçalho do download normal) **não** prova que o
conteúdo é o mesmo. A garantia vem de **fixar a revisão**: o conteúdo de uma revisão do Drive é
imutável, então tudo que é baixado de `revisions/{rev}` pertence a essa versão, mesmo que o
arquivo seja substituído durante a transferência.

### Desenho adotado
- **Identidade de versão de cada bloco = revisão** (`rev:<headRevisionId>`, com hash no nome da
  pasta do cache). Blocos de revisões diferentes ficam em chaves diferentes e nunca se misturam.
- **Versão fixada por abertura**: `player_source` (ou o 1º pedido) consulta `files.get` com prazo
  curto e fixa a revisão atual; todos os trechos daquela abertura vêm dessa revisão. Uma nova
  abertura fixa de novo (pega a versão nova, se houver).
- Revisão remota ≠ revisão do banco ⇒ toca a remota e sinaliza `changedSinceSync` (aviso).
- Revisão fixada some no meio (404) ⇒ falha `changed` (reabrir resolve uma vez).
- `Content-Range` com início ou total diferente do fixado ⇒ resposta descartada, nada vai para o
  cliente nem para o cache (defesa extra; não é a garantia principal).
- Arquivo **sem** `headRevisionId` ⇒ transmitido **sem cache** (sem identidade de versão não se
  grava nada). Hoje: 0 de 1.613 vídeos estão nesse caso.
- Sem conexão ⇒ revisão da última sincronização; só blocos dessa revisão são servidos.
- Cache antigo (chave por md5, Etapas 0–3) deixa de ser usado e sai pelo LRU naturalmente.

### Limitações que permanecem
- **Imutabilidade da revisão é uma propriedade do Drive**, confirmada por amostragem (md5 de um
  arquivo inteiro), não verificada bloco a bloco em toda reprodução.
- **Blocos no disco** só têm o tamanho conferido; corrupção física do disco não é detectada.
- **Sem conexão e sem sincronização recente**: toca a revisão conhecida pelo banco (conteúdo
  antigo, porém íntegro e de uma única versão) ou nada.
- Revisões sem `keepForever` podem ser expurgadas pelo Drive com o tempo; o efeito é só uma
  falha `changed` recuperável por reabertura.

## 4. Restrição do proxy à biblioteca ativa (cuidado 2)

- O `core` não depende do `store`. Nova interface no proxy: `MediaResolver`
  (`resolve(id) -> Option<MediaInfo>`), implementada no `src-tauri` sobre o `Store`.
- Um id só é servido se, **na raiz ativa**: `drive_items.kind = 'video'`, `deleted_at IS NULL`,
  e existe `catalog_nodes.role = 'lesson'` para ele. Qualquer outro caso ⇒ **404 sem consultar
  o Drive** (nem `files.get`).
- `MediaInfo` traz md5/tamanho/extensão do banco (usados offline e para o aviso de divergência).
- Consulta por chave primária (indexada), em `spawn_blocking`; memoizada por 30 s para não
  bater no banco a cada Range. Troca de raiz ou nova classificação limpa a memória.
- `player_source(lessonId)` aplica a mesma validação antes de devolver a URL.

## 5. CORS e `/stats` (cuidado 3)

- `Access-Control-Allow-Origin` removido de **todas** as respostas de mídia (o `<video>` sem
  `crossorigin` não precisa de CORS). O player não usará `crossOrigin` nem `fetch` no proxy.
- `/stats` só existe com a feature Cargo `diagnostics` (usada por `stage0`/`harness`, que mantêm
  CORS apenas nessa rota). O app (`src-tauri`) não habilita a feature.
- A validação 4.5 lê métricas por um comando Tauri `player_debug_stats` compilado só em
  `debug_assertions` (o release não o tem).
- **Validação obrigatória**: reprodução real no WebView2 após a remoção, no build de
  desenvolvimento **e** num build release (`tauri build --no-bundle`; ~1,5 GB temporários em
  `target/release`, apagados após o teste com autorização).

## 6. Erros: recuperáveis × definitivos (cuidado 4)

Fluxo: no `error`/travamento do `<video>`, a interface chama `player_diagnose(lessonId)`, que
devolve a última falha registrada pelo proxy para aquele id (categoria + se é recuperável),
sem tokens nem URLs.

| Categoria | Exemplos | Tipo | Comportamento |
|---|---|---|---|
| `network` | queda de conexão, timeout, DNS | Recuperável | Até **3** tentativas automáticas (1 s, 3 s, 8 s), retomando no mesmo tempo. Depois: botão "Tentar novamente". |
| `upstream_busy` | 429, 5xx, rate limit | Recuperável | Idem (o `send()` já faz backoff por baixo). |
| `session_restarted` | reconexão trocou porta/chave | Recuperável | **1** nova tentativa com URL nova, mesmo tempo. |
| `offline_uncached` | sem rede e trecho não está no cache | Aguarda condição | **Sem** tentativas cegas. Mensagem específica; retoma quando a sessão voltar a ficar online (evento de autenticação) ou pelo botão. |
| `changed` | Content-Range diverge dos metadados | Recuperável 1× | Recarrega metadados uma vez; se repetir ⇒ definitivo. |
| `auth` | renovação falhou / `invalid_grant` | **Definitivo** | Sem retry. "Conecte novamente" → Configurações. |
| `forbidden` | 403 sem acesso / download bloqueado | **Definitivo** | Sem retry. |
| `not_found` | removido do Drive, fora da biblioteca | **Definitivo** | Sem retry. "Sincronize a biblioteca." |
| `unsupported` | `MEDIA_ERR_DECODE` / `SRC_NOT_SUPPORTED` | **Definitivo** | Sem retry. |

- O orçamento de 3 tentativas zera após 30 s de reprodução sem erro (evita laço infinito em
  falhas intermitentes, sem punir quedas isoladas).
- **Falha rápida no streaming**: leituras de mídia usam um orçamento curto no upstream
  (ex.: 2 tentativas, ≤ ~5 s no total) em vez das 7 do `send()` usado pela sincronização; com a
  sessão offline o proxy nem tenta o Drive. A sincronização mantém o comportamento atual.

## 7. Offline (cuidado 5)

- O app **não promete reprodução offline completa**. Mensagem: "Sem conexão. Apenas trechos
  já carregados nesta máquina podem ser reproduzidos."
- Comando `player_cached_ranges(lessonId)` devolve os intervalos (em segundos aproximados,
  derivados dos blocos e da duração) presentes no cache para a versão conhecida. Offline, a
  linha do tempo marca esses trechos; buscar fora deles mostra `offline_uncached` em < 5 s.
- Teste real (4.5) mede separadamente: (a) trecho em cache toca offline; (b) seek para trecho
  não baixado falha rápido com a mensagem certa e **0** tentativas repetidas; (c) ao voltar a
  rede, retoma do mesmo ponto; (d) fração cacheada reportada só em agregados.

## 8. Subetapas

### 4.1 Acesso seguro e contexto da aula (backend)
- Escopo: `MediaResolver` + validação de aula; versão por estado (seção 3); falha rápida no
  streaming; registro de última falha por id; `player_lesson`, `player_source`,
  `player_diagnose`, `player_cached_ranges`, `player_prefs_get/set`; remoção de IDs dos logs;
  CORS fora e `/stats` atrás de `diagnostics`; investigação de cabeçalhos de versão (1 requisição
  Range real, autorizada).
- Arquivos: `crates/core/src/{proxy,drive,cache}.rs`, `crates/core/Cargo.toml` (feature),
  `crates/store/src/catalog_view.rs` (ordem anterior/próxima, `MediaInfo`), novo
  `src-tauri/src/commands/player.rs`, `src-tauri/src/{main,state}.rs`, `crates/harness`,
  `crates/stage0` (habilitar `diagnostics`).
- Riscos: quebrar testes da Etapa 0 (mitigação: mudanças aditivas, `resolver` opcional nos
  testes antigos); custo de consulta ao banco por Range (memoização).
- Testes: ordem anterior/próxima (submódulos, aulas na raiz, travessia de módulos, pontas);
  id fora da raiz/ não-aula/removido ⇒ 404 e **0** requisições ao Drive; md5 remoto ≠ banco ⇒
  chave remota + aviso; Content-Range divergente ⇒ nada gravado; offline ⇒ cache toca,
  não-cacheado falha em < 5 s; classificação de cada erro; logs capturados sem ids; resposta de
  mídia sem `Access-Control-Allow-Origin`; `/stats` ausente sem a feature; prefs validadas;
  testes da Etapa 0 inalterados.
- Conclusão: `cargo test` verde; clippy sem avisos novos; nenhuma rota serve item fora da
  biblioteca.

### 4.2 Tela do player e controles
- Escopo: rota própria; `<video>` (`object-contain`, fundo `--xf-color-video-bg`); barra com
  play/pausa, linha do tempo (carregado/cacheado), tempo, ±10 s, volume, mudo, velocidade, tela
  cheia; atalhos (Espaço/K, ←/→ 5 s, J/L 10 s, ↑/↓, M, F, Esc); carregamento (spinner após
  300 ms; "conexão lenta" após 15 s); prefs D3; controles somem após 3 s só em reprodução e
  nunca para o foco do teclado.
- Arquivos: novo `src/features/player/` (PlayerPage, Controls, Timeline, usePlayer,
  usePlayerPrefs), `src/app/App.tsx`, `src/lib/ipc.ts`, `src/lib/ipc-mock.ts`,
  `src/styles/tokens.css`, `src/components/ui/icons.tsx`.
- Risco: tela cheia do elemento no WebView2 pode cobrir só a janela — testar no 1.º dia;
  alternativa `getCurrentWindow().setFullscreen()` (capacidade `core:window:allow-set-fullscreen`).
- Testes (Vitest, `<video>` simulado): cada controle, teclado/foco, `role=slider` com rótulos,
  prefs gravadas/lidas, `check:tokens`.
- Conclusão: controles por mouse e teclado; layout sem quebra de 960×600 a 4K.

### 4.3 Navegação e integração com o curso
- Escopo: aulas na página do curso viram "Assistir"; anterior/próxima (botões e Shift+P/N);
  lista lateral do módulo (recolhível); painel de fim de aula (D2); "← Curso" volta com o
  módulo aberto e a aula visível; materiais listados (D4).
- Arquivos: `src/features/catalog/CoursePage.tsx`, `src/features/player/*`, testes.
- Testes: pontas (primeira/última), travessia de módulos, sem avanço automático no `ended`,
  retorno ao curso com módulo certo aberto.
- Conclusão: percorrer um curso inteiro só com "Próxima aula".

### 4.4 Falhas, recuperação e ciclo de vida
- Escopo: tabela da seção 6 na interface; orçamento de tentativas; retomada no mesmo tempo;
  nova URL após reconexão; offline (seção 7); saída limpa (`pause`, remover `src`, `load()`);
  eventos para a Etapa 6 (`lesson_opened`, `progress` ≤ 1/15 s, `paused`, `seeked`, `ended`,
  `closed`) via `onPlaybackEvent` **sem consumidor e sem persistência**.
- Testes: cada categoria (definitivas ⇒ 0 tentativas; recuperáveis ⇒ ≤ 3), zeragem do orçamento,
  tempo preservado, limpeza ao desmontar, eventos e limitação de frequência; Rust: fechamento do
  player encerra o upstream.
- Conclusão: nenhum erro deixa a tela sem ação; causas definitivas nunca geram retentativa.

### 4.5 Validação real
- Roteiro CDP com agregados apenas (sem títulos/ids; capturas só da janela e apagadas):
  menor, mediano e maior vídeo — início sem/com cache, seeks; consumo × assistido; 0 bytes após
  pausar e após fechar; cache ≤ limite; 401 → renovação durante reprodução; travessia de módulos;
  tela cheia e janela mínima; prefs após reiniciar; offline (seção 7); build release sem CORS
  e sem `/stats` reproduzindo normalmente.
- Conclusão: critérios da seção 10 atendidos; catálogo e sincronização sem regressão.

## 9. Pendências anteriores

| Pendência | Classificação |
|---|---|
| Teste real do modo offline | Recomendada — feita na 4.5 (escopo da seção 7). |
| Restauração de rolagem | Parcial na 4.3 (player → curso). Curso → biblioteca: posterior. |
| Revogar autorização ao desconectar | Posterior. |
| Importação do `client_secret.json` com backend real | Posterior. |
| Sobras em Temp de testes antigos | Posterior (pequena; só se autorizada). |
| Editor de correções manuais | Posterior. |

## 10. Critérios de aceite da Etapa 4

1. Qualquer aula do catálogo real abre no player integrado: início < 2 s sem cache, < 200 ms com cache.
2. Seek pronto com mediana < 1,5 s; pausar e fechar ⇒ +0 bytes do Drive.
3. Controles de 4.2 funcionam por mouse e teclado; tela cheia ocupa o monitor; volume, mudo e
   velocidade persistem após reiniciar o app.
4. Anterior/próxima percorrem um curso inteiro, atravessando módulos; ao terminar uma aula
   aparece "Próxima aula" e **nada avança sozinho**.
5. O proxy só serve vídeos que são **aulas da biblioteca ativa**; demais ids ⇒ 404 sem
   requisição ao Drive.
6. Online, a versão do cache vem do `files.get` atual; divergência com o banco gera aviso e
   nunca mistura versões; Content-Range divergente não grava no cache. Limitações da seção 3
   documentadas.
7. Erros definitivos (auth, 403, 404, formato) ⇒ **0** tentativas automáticas; recuperáveis ⇒
   no máximo 3, retomando no mesmo tempo.
8. Offline: trechos em cache tocam; trecho não baixado falha em < 5 s com mensagem específica e
   sem tentativas repetidas; nenhuma promessa de reprodução offline completa.
9. Respostas de mídia sem CORS; `/stats` ausente no app; reprodução real validada no WebView2
   em dev e release após a remoção.
10. Nenhum token, URL de streaming ou id do Drive em logs; nenhuma escrita no Drive; cache
    dentro do limite.
11. Eventos de reprodução emitidos sem persistência de progresso.
12. `cargo test`, `npm run verify` e clippy verdes, sem avisos novos; catálogo e sincronização
    sem regressão.

## 11. Sequência

4.1 → 4.2 → 4.3 → 4.4 → 4.5, cada uma com aprovação específica. Commit único
"feat: implement lesson player" (nome a confirmar) após aprovação da 4.5. Sem push.

## 12. Resultado da 4.1 (24/11/2026)

### O que foi feito
- `crates/core/src/proxy.rs`: lista de permissão (`MediaResolver`), versão fixada por revisão,
  modo só-cache, falha rápida, registro da última falha por aula (`FailureKind` + `RetryHint`),
  `cached_ranges`, sem CORS na mídia, `/stats` só com a feature `diagnostics` **e** opção ligada;
  erro HTTP limpo (503) quando, sem conexão, o início do trecho não está no cache; o bloco é
  acumulado para o cache **antes** de ser entregue (corrige perda do último bloco quando o player
  fecha a conexão logo após o último byte — existia desde a Etapa 0).
- `crates/core/src/drive.rs`: `open_media_fast`/`get_file_fast` (3 tentativas, prazo 4,5 s até os
  cabeçalhos), download e metadados por revisão, erros tipados (`NetworkError`,
  `UnauthorizedError`, `UpstreamBusyError`) e **erros de rede sem URL** (a URL contém o id).
- `crates/store/src/player_view.rs`: `lesson_context` (ordem = página do curso), `playable_lessons`
  (aulas visíveis da raiz), `catalog_generation`.
- `src-tauri`: `LibraryResolver` (lista reconstruída quando raiz, sincronização ou classificação
  mudam), proxy do app sempre com lista de permissão e sem diagnóstico, comandos `player_lesson`,
  `player_source`, `player_diagnose`, `player_cached_ranges`, `player_prefs_get/set`,
  `player_debug_stats` (só debug). Troca de biblioteca esquece as versões fixadas.
- `crates/stage0`: subcomando `version-probe`; `stage0` e `harness` habilitam `diagnostics`.

### Validação real (WebView2, app em desenvolvimento, 1 aula real de 61 MB / 6,5 min)
| Verificação | Resultado |
|---|---|
| Reprodução após remover CORS | tocando, 1280×720, sem erro de mídia |
| Início (cache frio) | 3,0 s · seeks 1,2–2,0 s (mediana 1,6 s); um seek para trecho em cache: 51 ms |
| 1º byte via proxy × Drive direto (mesmo momento) | proxy 1,05–1,23 s; Drive direto 1,0–1,5 s (as duas rotas) → o proxy acrescenta ~0,1 s; a latência do Drive hoje está acima da medida na Etapa 0 (~0,7 s) |
| `player_source` (files.get + fixação) | 0,26 s |
| Após pausar / após fechar | +0 bytes / +0 bytes |
| Reabrir a mesma aula | tocando em 28 ms, 0 bytes do Drive (cache da revisão) |
| Id fora da biblioteca | `not_found` no comando; 404 no proxy |
| `/stats`, Host errado, chave errada | 404 / 404 / 404 |
| Cabeçalho CORS na mídia | ausente |
| Log em nível debug (3.613 linhas) | 0 ids do Drive, 0 URLs de vídeo/Drive, 0 tokens |
| Feature `diagnostics` no app | ausente (`cargo tree -p xandynflix`); presente só em stage0/harness |

Pendente para a 4.5 (conforme plano): validação no build release, offline real, renovação de
token durante a reprodução, metas de tempo com amostra maior (a meta de início < 2 s e seek
< 1,5 s depende da latência do Drive no dia; reavaliar com medição de referência no mesmo momento).

## 13. Resultado da 4.2 (24/11/2026)

- Rota `#/assistir/:courseId/:lessonId` fora do AppShell (sem barra lateral); cabeçalho com
  "Voltar ao curso", caminho curso › módulo(s) › aula e "Aula N de M".
- `src/features/player/`: `PlayerPage` (dados da aula, tela cheia, informações, materiais),
  `VideoPlayer` (vídeo sem controles nativos, controles próprios, teclado, estados, painel de
  fim), `Slider` (role=slider acessível), `usePlayerPrefs` (D3, gravação agrupada; a escolha
  local prevalece sobre leitura em andamento).
- Tela cheia da **janela** via Tauri (`core:window:allow-set-fullscreen`) — confirmado: cobre o
  monitor (1920×1080); Esc volta ao tamanho anterior.
- Fim da aula: painel "Fim da aula" com **Próxima aula** e **Voltar ao curso**; última aula:
  **Fim do curso**. Nenhum avanço automático (confirmado no WebView2).
- Erros: definitivos sem "Tentar novamente"; autorização leva às Configurações; recuperáveis com
  nova tentativa manual que retoma no mesmo ponto (tentativas automáticas ficam para a 4.4).
- Validação visual (CDP, viewport emulado): 960×600, 1366×768, 1920×1080, 3840×2160 (escala 1 e
  2) — 0 controles sobrepostos, vídeo inteiro na área, título e navegação visíveis sem rolar,
  sem rolagem horizontal. Corrigidos durante a validação: menu de velocidade quebrando linha;
  painéis de fim/erro sem contraste sobre quadros claros.
- Ficam para a 4.3 (conforme plano): links "Assistir" na página do curso, lista lateral das aulas
  do módulo e retorno ao curso com o módulo aberto.

## 14. Resultado da 4.3 (24/11/2026)

- Página do curso: cada aula é um link "Assistir" (nome acessível "Assistir aula N: título").
  Curso sem aulas reproduzíveis mostra aviso e nenhum link.
- Player: lista lateral das aulas do módulo imediato (ou do curso, se a aula estiver fora de
  módulo), na ordem do catálogo, aula atual com `aria-current="page"` e destaque; navegação direta
  sem reprodução automática e sem empilhar histórico (substitui a entrada). Coluna fixa a partir de
  1280 px; abaixo, painel sobre o vídeo que termina acima da barra de controles. Aberta/fechada só
  durante a sessão.
- Voltar ao curso (botão ou Esc): envia a aula e o caminho de módulos; a página reabre os módulos
  que estavam abertos + o da aula, volta à mesma posição de rolagem (mesma aula) ou centraliza a
  aula que estava tocando (se mudou no player), e marca essa linha. Estado guardado só em memória
  (`courseViewState`), sem persistência — não é histórico (Etapa 6).
- Backend da 4.1 inalterado.

## 15. Resultado da 4.4 (24/11/2026)

- Recuperação na interface (backend da 4.1 inalterado): rede/Drive ocupado → até 3 tentativas
  automáticas (1 s, 3 s, 8 s) retomando no mesmo ponto; arquivo alterado → 1 reabertura;
  definitivos → nenhuma; trecho fora do cache sem conexão → nenhuma tentativa cega. Orçamento
  renovado após 30 s de reprodução estável. Uma recuperação por vez (falhas durante uma tentativa
  agendada são ignoradas; diagnóstico único por vez).
- **Achado no WebView2 real**: com a rede caindo no meio do vídeo, o Chromium muitas vezes NÃO
  dispara `error` (refaz pedidos em silêncio e fica em "carregando"). Adicionada verificação de
  travamento: enquanto o vídeo espera dados, consulta `player_diagnose` a cada 4 s; falha
  registrada no proxy → recuperação; só lentidão → continua esperando.
- **Achado em desenvolvimento**: o StrictMode deixava o player marcado como "fechando" após a
  montagem dupla, desativando a recuperação. Corrigido; teste sob StrictMode adicionado.
- Sem conexão: a barra marca em verde só os trechos reais do cache (`player_cached_ranges`), com a
  fração disponível ("Sem conexão: N% disponível" / "Aula inteira…" / "Nada desta aula…"). Busca
  fora deles: aviso imediato e UMA verificação de conexão (se voltou, retoma no ponto pedido).
  A partir de um erro "sem conexão", escolher um trecho marcado volta a tocar do cache.
- Conexão de volta: evento `online` do sistema (quando houver) ou a próxima ação do usuário
  (botão "Tentar novamente" ou pedido de trecho) reconectam e retomam no mesmo ponto.
- Eventos em memória (`playbackEvents.ts`, sem consumidor e sem persistência): started, paused,
  resumed, seeked (direção, de/para), ended, error (código fechado, recuperável, tentativa),
  recovered, closed, lesson_changed. Só ids do catálogo, posições e códigos — sem URL, chave,
  títulos ou mensagens.
- Validação real com queda/volta de rede simulada (proxy CONNECT local só para o tráfego do app):
  travamento detectado em ~4 s, alerta "sem conexão" com 18–25% marcados em ~6,8 s; tocar do cache
  com 0 bytes do Drive; aviso de trecho não baixado em ~0,17 s; com a rede de volta, retomada no
  ponto pedido em ~5,3 s com dados do Drive.

## 16. Resultado da 4.5 — validação final (25/11/2026)

Amostra: 5 aulas de 5 cursos diferentes, sem cache prévio (31 s, 5,9 min, 7,8 min, 12,6 min e
41,7 min — a mais longa da biblioteca). Referência do Drive direto (`stage0 version-probe`, mesmo
momento): 1º byte com mediana 0,75 s (0,49–1,09 s), igual nas rotas normal e por revisão.

| Métrica | Resultado | Meta |
|---|---|---|
| Início sem cache (da navegação até tocar) | 1,49–1,99 s | < 2 s ✔ |
| 1º byte via proxy, trecho não baixado | mediana 0,79 s (0,51–1,30 s) vs Drive direto 0,77 s | sobrecarga ≈ 0 ✔ |
| Busca para trecho não baixado | mediana 1,20 s (0,63–1,56 s) | < 1,5 s ✔ (mediana) |
| Busca para trecho em cache | 0,06–0,19 s | — |
| Reabertura com cache (navegação até tocar) | 0,56–0,63 s, 0 KB do Drive | ver nota |
| — dos quais: fixação de versão (`files.get`) | ~0,26 s | decisão 4.1 |
| — dos quais: vídeo a partir do cache | 12–26 ms | < 200 ms ✔ |
| Consumo durante reprodução (4×, 60 s) | 3,1–4,0 MB baixados para 3,5–5,4 MB esperados | ≤ assistido ✔ |
| Após pausar / após fechar | +0 bytes / +0 bytes (5 de 5) | 0 ✔ |
| Renovação do token durante reprodução | 6 renovações, 0 erros, reprodução contínua; custo medido no proxy ≈ +1 s | ✔ |
| Erros no proxy / na tela | 0 / 0 | ✔ |

Rede (simulador local, só tráfego do app): queda detectada em ~4 s, alerta "sem conexão" em
6,9 s com a fração real em cache (19%); trecho em cache toca com 0 bytes do Drive; trecho não
baixado → aviso em 0,17 s; tocando através da borda do cache → parada com alerta (ver limitação);
rede de volta → retomada no ponto pedido em 4,7 s.

Cache: 17 arquivos, todos aulas da biblioteca ativa, 100% dos blocos sob a revisão atual do
arquivo, 0 blocos de tamanho errado, 0 temporários órfãos; 383 MB de 2 GB.
Isolamento: módulo, curso, material, raiz e id inexistente → `not_found` e 404 no proxy, 0
pedidos ao Drive.

Versão final (release, `tauri.localhost`, CSP de produção): toca; mídia sem CORS; `/stats` 404;
`fetch` da página ao proxy bloqueado; `player_debug_stats`/`player_debug_poison_token`
indisponíveis; teclado, busca (0,13 s em cache), tela cheia (cobre o monitor e restaura),
próxima aula, lista lateral; preferências preservadas após fechar e reabrir o app.

Limitações registradas:
- Reabertura com cache não chega a < 200 ms na tela porque cada abertura consulta a versão no
  Drive (`files.get`, ~0,26 s) — escolha da 4.1 para nunca misturar versões; o vídeo em si sai do
  cache em ~20 ms.
- Sem conexão, tocando em direção ao fim do trecho em cache, o Chromium lê adiante, recebe o erro
  do trecho não baixado e para ~4 s antes do fim do trecho disponível.
- Um caso isolado de busca com token recém-invalidado levou 6,3 s no player (os demais: 0,1–0,2 s;
  no proxy, +1 s); sem erro.
- Na versão final (sem console), os logs do app não são gravados em lugar nenhum.
- Mudança de arquivo no Drive durante a reprodução não foi provocada no Drive real (sem escrita);
  coberta pelos testes do proxy com simulador.
