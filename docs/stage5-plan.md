# Etapa 5 — Identidade visual

Aplicação da identidade visual aprovada ao aplicativo. **Somente aparência**: nenhuma mudança em
sincronização, banco, classificação, player (lógica), IPC ou backend. Histórico, progresso e
gamificação passaram a ser a **Etapa 6**.

## Direção aprovada

- **Interface:** design gráfico contemporâneo / estilo suíço moderno — blocos de cor, cantos retos,
  tipografia expandida (Archivo) e dados em mono. Fundo escuro.
  _(Registrada inicialmente como “Electric Cinema + Digital Brutalist”; nomenclatura substituída em
  25/11/2026, sem mudança no que foi implementado nas subetapas 5.1–5.3.)_
- **Capas dos cursos:** **Futuristic Digital Art com rostos humanos — coleção “Sinal Humano”**, com
  três intervenções digitais sobre a figura humana: **Dissolução**, **Fratura luminosa** e **Grade**
  (ver decisão 11). Direções anteriores das capas (SVG, cinematográfica, suíça) foram substituídas.
- Quatro cores **oficiais**: azul-marinho `#071426` (fundo), creme `#F4F1E8` (texto), azul elétrico
  `#0048D6` e amarelo ácido `#FCFC04`. Os demais tons são derivados delas (superfícies, bordas,
  textos secundários).
- Evitar: aparência de dashboard genérico, excesso de efeitos, gradientes gratuitos, estética
  artificial de interfaces geradas por IA.

## Decisões (aprovadas em 25/11/2026)

| # | Decisão |
|---|---|
| 1 | Esta é oficialmente a Etapa 5; histórico/progresso/gamificação → Etapa 6 (referências atualizadas). |
| 2 | ~~Capas SVG geradas pela interface~~ — **substituída em 25/11/2026** (ver decisões 6–9). |
| 3 | Fontes **Archivo Variable** (eixos de peso e largura) e **JetBrains Mono**, empacotadas localmente. Manrope removida. |
| 4 | Logo tipográfico provisório redesenhado; identidade definitiva pode vir depois. |
| 5 | Páginas `/dev/ui` e `/dev/capas` só no ambiente de desenvolvimento, ausentes do build final. |
| 6 | **Paleta oficial** (marinho, creme, azul, amarelo) e derivados aprovados; ver tabela de tokens abaixo. |
| 7 | _Substituída pela decisão 11 (só a direção visual; a origem por IA continua)._ ~~**Thumbnails = imagens geradas por IA** (opção C), temáticas do conteúdo de cada curso, tratamento cinematográfico uniforme, predominância de marinho e azul elétrico, amarelo só em detalhes pontuais e sem saturação excessiva. Empacotadas no app (`img-src 'self'`): sem backend, sem mudar a CSP. **Primeiro uma amostra de 4 cursos de assuntos diferentes para aprovação; as 81 só depois.** Número e tipografia podem ser sobrepostos à imagem se o resultado for bom. As capas SVG deixam de ser a solução principal.~~ |
| 8 | **Hero da página inicial**: imagem temática, degradê, título, informações da última aula, botão “Continuar assistindo” e componentes **separados** de progresso da aula e do curso. Sem histórico persistido (até a Etapa 6), mostra um **estado alternativo real**: curso em destaque com “Começar curso”. **Nenhum dado de reprodução ou porcentagem inventado.** Persistência e dados reais → Etapa 6. |
| 9 | **Exceção de degradê só no hero**, exclusivamente para leitura do conteúdo sobre a imagem. Gradientes decorativos continuam proibidos no restante do app. |
| 10 | _Substituída pela decisão 11._ ~~Capas em design gráfico suíço (pôsteres abstratos, sem texto, orçamento de cor, 6 modelos de composição).~~ |
| 11 | **Capas = Futuristic Digital Art, coleção “Sinal Humano”** (referências do Pinterest analisadas na 5.4): figura humana (rosto, busto ou corpo; pessoas fictícias e diversas) atravessada por uma intervenção digital — **Dissolução** (faixas de glitch), **Fratura luminosa** (escultura com rachaduras de luz) ou **Grade** (colagem em células com retícula/pixel/duotom). DNA comum: pouca luz, sombras marinho, luz azul elétrico, realces creme, acentos amarelos emitidos, três planos de profundidade, granulação fina. Paleta oficial como roteiro de luz (sem vermelho/verde/roxo/magenta/laranja). Composição livre (ponto focal e zona calma registrados por capa). Meta: 81 capas individuais; teste inicial com 3 cursos de categorias diferentes (Programação, Inteligência Artificial e Banco de Dados). Sem texto nas imagens (regra herdada — confirmar na produção). Ferramenta de geração: **ainda não decidida** (nenhum custo autorizado). |
| 12 | **Capa provisória única** (`assets/capa-provisoria.jpg`, resolvida em `src/features/catalog/covers.ts`) para todos os cursos até as capas definitivas. **É uma imagem de terceiros (referência do Pinterest): NÃO deve entrar no repositório público.** |
| 13 | **5.5:** destaque = sempre o curso 01; busca na barra superior; hero recolhe com busca ativa; sincronização só na barra superior; atalhos Estrutura do Drive / Revisão / Trocar pasta. **960×600: opção 3** — aceitar que as capas comecem abaixo da dobra e seja preciso rolar. |
| 14 | **5.6:** “Começar curso” no cabeçalho (primeira aula real; oculto sem aulas); voltar = ícone + “Voltar à biblioteca”; materiais com apresentação própria só na página do curso (o `MaterialRow` do player fica para a 5.7); aula que voltou do player = só a barra amarela de 3 px, sem texto (estado só da sessão). |

Observações do usuário:
- Métricas da biblioteca calculadas dos dados reais (nada fixo no código); o nº de cursos acompanha o catálogo.
- Capas visualmente distintas entre si.
- Legibilidade em primeiro lugar, sobretudo títulos longos e a janela mínima 960 × 600.
- Contraste: critérios WCAG para texto normal (4,5:1), texto grande (3:1) e elementos de interface (3:1).

## Regras de cor

- **brand (azul)** = campo de cor em **blocos grandes** (botão principal, faixas, capas, hero), para
  ter presença sobre o marinho (~2,5:1 entre os dois) → **nunca texto** (o teste falha com `text-brand`).
- **canvas** = marinho; **fg** = creme (nunca branco puro); texto sobre o azul = creme; texto sobre
  o amarelo = marinho.
- **accent (amarelo)** = ativo/atual: foco, progresso do vídeo, aula atual, item de navegação ativo.
  Texto sobre amarelo usa `accent-fg` (quase preto).
- **warning** é laranja, distinto do amarelo da marca.
- Cores só em `src/styles/tokens.css`, em hexadecimal (lido por `src/test/contrast.test.ts`).

## Subetapas (cada uma só começa com aprovação; commit único no fim)

Critérios comuns: `npm run verify` passando; testes de Rust intactos; nenhum diff em `crates/`,
`src-tauri/`, `src/lib/ipc*.ts` ou hooks de dados.

| # | Subetapa | Aceitação visual | Aceitação funcional |
|---|---|---|---|
| 5.1 | Fundamentos: tokens, fontes, foco, barra de rolagem, remoção de gradientes, teste de contraste | App em preto/azul/amarelo sem gradientes | Teste de contraste passa; azul nunca como texto |
| 5.2 | Componentes base + logo + `/dev/ui` | Todos os componentes e estados na página de dev | Teclado e foco visível |
| 5.3 | Moldura (barra lateral, faixa offline) e telas de entrada | Item ativo com barra amarela; login sem gradiente | Navegação, reconexão e login iguais; `auth-flow` passa |
| 5.4 | **Parcial** — feito: capa provisória única. Pendente: capas definitivas “Sinal Humano” (teste com 3 cursos → aprovação → 81). Plano original: ~~Thumbnails por IA: **amostra de 4 cursos → aprovação → 81 imagens**;~~ componente de capa (imagem + sobreposição opcional de número/título) + `/dev/capas` | Usuário aprova a amostra e depois o catálogo inteiro; tratamento uniforme | Imagem decorativa (`alt=""`), título em texto, imagens locais empacotadas; fallback sem imagem para curso novo |
| 5.5 | Biblioteca: **hero** (imagem, degradê de leitura, curso em destaque + “Começar curso”; estrutura para “Continuar assistindo” e progresso da aula/curso, oculta sem dados), métricas reais, busca/filtros, grade de capas | Legível em 960, 1280 e 1920 px; texto do hero ≥ 4,5:1 sobre o pior ponto da imagem com degradê | Nenhum dado de reprodução inventado; busca, filtros na URL, contexto ao voltar; `catalog-flow`/`library-flow` passam |
| 5.6 | Página do curso | Aula que voltou do player identificável | Posição, “Expandir todos”, navegação iguais |
| 5.7 | Player (só `className`) | Progresso amarelo, cache verde, avisos no estilo novo | Diff de `VideoPlayer.tsx`/`Slider.tsx` só em classes; testes do player **sem alteração** |
| 5.8 | Revisão, Estrutura do Drive, Configurações, seletor de pasta | Estados vazio/erro/carregando padronizados | `review-flow` passa; pasta, cache e desconexão iguais |
| 5.9 | Validação no WebView2 real (960×600, 1280×800, 1920×1080, movimento reduzido, teclado) | Relatório com capturas | Commit único após aprovação, sem push |

Testes que dependem de classes (manter as classes nos mesmos elementos): `catalog-flow.test.tsx`
(`.line-clamp-2`, `.truncate`) e `navigation-flow.test.tsx` (`.tabular-nums`).

## 5.1 — Fundamentos (resultado)

- `tokens.css`: nova paleta (neutros frios, `brand` azul, `accent` amarelo, `warning` laranja,
  foco amarelo), escala tipográfica (`text-display-xl` … `text-micro`), fonte mono, raios 0–2 px,
  cartões sem sombra, gradientes `hero`/`card` removidos.
- `global.css`: Archivo (peso + largura) e JetBrains Mono; utilitários `font-display` (Archivo
  expandida) e `font-data` (mono tabular); barra de rolagem reta.
- Classes ajustadas à nova semântica (somente `className`): botão principal → `bg-brand`;
  `bg-hero` removido de 3 telas; botão grande de reproduzir com `hover:text-accent-fg` (ícone
  branco ficaria invisível sobre o amarelo).
- Novo `src/test/contrast.test.ts`.

### Revisão da paleta (25/11/2026, antes da aprovação formal da 5.1)

| Token | Valor | |
|---|---|---|
| `canvas` | `#071426` | **oficial** — azul-marinho |
| `surface` / `surface-raised` / `surface-hover` | `#0B1B31` / `#11243F` / `#182E4D` | derivados do marinho |
| `border` / `border-strong` | `#223A5C` / `#5A7397` | derivados (a forte delimita campos: ≥ 3:1) |
| `fg` | `#F4F1E8` | **oficial** — creme |
| `fg-muted` / `fg-subtle` | `#C4C0B4` / `#A19F97` | derivados do creme |
| `brand` / `brand-hover` / `brand-fg` | `#0048D6` / `#0A56F0` / `#F4F1E8` | **oficial** — azul elétrico; texto creme |
| `accent` / `accent-hover` / `accent-fg` / `accent-soft` | `#FCFC04` / `#FFFF6B` / `#071426` / `#FCFC041F` | **oficial** — amarelo ácido; texto marinho |
| `focus` | `#FCFC04` | |
| `warning` / `danger` / `success` | `#FF7A1A` / `#FF5C4D` / `#3DDC84` | estados |
| `scrim` | `#071426BF` | marinho 75% |

O teste de contraste também confere que as quatro cores oficiais estão nos tokens com os valores exatos.

## 5.2 — Componentes base (resultado)

- `components/ui/Button.tsx`: variantes `primary` (azul; no hover, barra amarela de 3 px — token
  `--xf-shadow-bar`), `accent` (amarelo, ação principal da tela), `secondary` (contorno forte),
  `ghost`, `danger`; estado desativado próprio por variante (sem opacidade: amarelo/azul translúcidos
  sobre o marinho ficam sujos); carregando mantém a cor. Novo `IconButton` (nome acessível obrigatório).
- `components/ui/Surface.tsx`: `Surface` sem sombra; `Notice` com tons `info`/`success`/`warning`/`danger`
  (barra lateral de 3 px); novos `Eyebrow`, `Tag`, `PageHeader`, `Stat`.
- `components/ui/form.tsx` (novo): `SearchInput`, `Select`, `SegmentedControl` — borda forte (≥ 3:1),
  papéis nativos preservados. Aplicados à busca/filtro/ordenação da biblioteca e ao limite de cache
  (pendência de contraste de borda registrada na 5.1).
- `components/ui/states.tsx` (novo): `EmptyState`, `ErrorState`, `Skeleton`. Esqueleto com pulso
  discreto (gradiente de brilho removido).
- Logo provisório (`Wordmark`): XANDYN + bloco amarelo FLIX; forma compacta X[F].
- Ícones: traço 2, pontas e junções retas; novos `SearchIcon`, `ChevronDownIcon`.
- Páginas de desenvolvimento (fora do build — verificado no `dist/`): `/dev/ui` (catálogo vivo de tokens
  e componentes; `?secao=<id>` abre numa seção) e `/dev/demo?para=<rota>` (navegador: entra com a
  biblioteca fictícia do backend simulado). Rotas `/dev/*` ficam fora do login; o restante do app
  continua atrás do `AuthGate`.
- Novo `components/ui/components.test.tsx`.

## 5.3 — Moldura e telas de entrada (resultado)

- Barra lateral (`app/AppShell.tsx`): fundo sólido `surface`; logo num cabeçalho de 72 px; rótulo
  “Navegação” em mono; itens de 48 px em Archivo 15 px. **Item ativo = aba recortada na cor do fundo
  do conteúdo + barra amarela de 3 px colada à borda esquerda** (token `--xf-shadow-bar-start`) +
  ícone amarelo. Contador de pendências em selo quadrado laranja (mono). Conta: iniciais num bloco
  azul, status em mono com indicador quadrado (verde/laranja).
- Faixa “sem conexão”: laranja sólido com texto marinho (7,08:1) e botão de contorno marinho; mesmo
  texto e mesma ação de reconexão.
- Telas de entrada (`AuthLayout`, `ConnectScreen`, `ClientConfigScreen`): metade esquerda com logo,
  manchete em Archivo expandida (“No seu ritmo.” num bloco azul) e princípios numerados em mono
  amarelo; metade direita = campo azul de altura total com o cartão de ação (marinho, barra amarela
  na base). Duas colunas desde 768 px: na janela mínima a ação principal aparece sem rolar.
- Abertura (`AuthGate`): logo grande e barra amarela de 3 px pulsando (respeita movimento reduzido).
- Ícone de configurações volta a ter pontas e junções arredondadas (reconhecimento > uniformidade).
- `/dev/demo` aceita `conta=desconectado` e `conta=sem-config`.
- Teste de contraste: + faixa offline (texto e contorno), contador sobre o item ativo, barra do
  item ativo, iniciais sobre azul; barra lateral agora sólida.

## 5.4 — Capas (resultado parcial; NÃO concluída)

- Implementado: capa provisória compartilhada por todos os cursos. `src/features/catalog/covers.ts`
  (`coverFor`, ponto único de resolução; enquadramentos `position` do card e `heroPosition` do hero),
  `src/features/catalog/CourseCover.tsx` (16:9, decorativa, `alt=""`), usada nos cards da biblioteca;
  `covers.test.tsx`. A imagem entra uma vez no build.
- A imagem (`assets/capa-provisoria.jpg`, 736×1308, vertical) é uma **obra de terceiros**: fica fora
  do git (`assets/` no `.gitignore`, desde a 5.9). `covers.ts` a procura de forma opcional
  (`import.meta.glob`): sem o arquivo (clone limpo), `src` é `null` e a capa vira um bloco neutro
  (`bg-surface-raised`) no card, no cabeçalho do curso e no hero — o build e os testes passam assim.
- Pendente: produção das capas definitivas (decisão 11), `/dev/capas`, manifesto por chave de hash.

## 5.5 — Hero e página inicial (resultado; **aprovada**)

Decisões aprovadas: destaque = sempre o curso 01 (primeiro na ordem numérica com aulas); busca na
barra superior; hero recolhe com busca ativa; atalhos Estrutura do Drive / Revisão (contagem real) /
Trocar pasta; sincronização (estado + ação) SÓ na barra superior — um único "Sincronizar agora".

- `features/home/HomeTopBar.tsx`: busca (`q` na URL, nome "Buscar cursos") + última sincronização + ação.
- `features/home/HomeHero.tsx`: imagem à direita (60% / 50% compacto) com `bg-hero-read` (único degradê,
  token `--xf-gradient-hero-read`: marinho sólido até 25% da imagem → transparente aos 85%); texto à
  esquerda sempre sobre marinho puro; rótulo "Em destaque · Curso N", título expandido (até 3 linhas no
  formato largo), informações reais, primeiro módulo real, "Começar curso" (amarelo → primeira aula no
  player) e "Ver curso"; barra amarela de 3 px na base. Altura `clamp(208px, 38vh, 420px)`.
  Nada de progresso/histórico (Etapa 6).
- `features/home/LibraryPanel.tsx`: h1 da página (nome da biblioteca), métricas reais (cursos, aulas,
  tamanho, conteúdo) e atalhos; coluna ao lado do hero a partir de 1536 px, faixa densa abaixo dele
  nas demais larguras (container query).
- `features/home/featured.ts`: `pickFeatured` e `firstLesson`.
- `features/catalog/useCatalogParams.ts`: busca/duração/ordenação na URL, fonte única.
- `features/catalog/LibraryCatalog.tsx`: seção "Meus cursos" (título + contagem + duração + ordenação).
- `features/catalog/covers.ts`: `heroPosition` (recorte largo).
- Testes: `features/home/home.test.tsx` (8) e guarda do degradê em `src/test/contrast.test.ts`.
- Conferência no app real (81 cursos): 1920×1080 e 1280×800 com a primeira linha de capas visível sem
  rolar; 960×600 com só ~26 px de capa visível — critério de 150 px substituído pela **opção 3**
  (decisão 13): aceito que as capas comecem abaixo da dobra.

## 5.6 — Página do curso (resultado; **aprovada**)

Decisões (14): “Começar curso” sim; voltar = ícone + “Voltar à biblioteca”; materiais com apresentação
própria só na página do curso (`MaterialRow` do player inalterado até a 5.7); aula que voltou do player
= só a barra amarela de 3 px (sem texto; estado só da sessão).

- `features/catalog/CoursePage.tsx`: só a apresentação mudou — a lógica (`courseViewState`, restauração
  de rolagem, sanfona, `watchPath`, retorno) é a mesma; o diff do bloco lógico é apenas de imports.
  Cabeçalho (rótulo “Curso N” em mono com número amarelo, título h1 em Archivo expandida sem corte,
  informações em mono numa única linha, aviso de aulas sem duração, “Começar curso” amarelo → primeira
  aula real via `firstLesson`, oculto sem aulas; capa à direita a partir de 768 px de cabeçalho, oculta
  abaixo). Módulos com “MÓDULO” + número grande em mono, título em negrito e contagem/duração em mono.
  Aulas com número e duração em mono, marcadores com `Tag`, “Assistir” amarelo no hover/foco. Materiais
  com `CourseMaterialRow` (tipo em `Tag`, tamanho em mono). Carregando = esqueleto; erro = `ErrorState`
  com “Tentar novamente”; curso sem aulas = `Notice` informativo.
- `features/catalog/CourseCover.tsx`: opção `fill` (ocupa o pai, sem 16:9) — cards inalterados.
- Testes: `features/catalog/course-page.test.tsx` (7); `catalog-flow.test.tsx` só trocou o seletor do
  botão de voltar (“← Biblioteca” → “Voltar à biblioteca”), mesmo comportamento verificado.
- App real (81 cursos), curso 01 e o título mais longo (70 caracteres) em 1920, 1280 e 960: título
  inteiro e primeiro módulo visíveis sem rolar nos três; sem rolagem horizontal; retorno do player marca
  a aula certa com a barra amarela.

## 5.7 — Player (resultado; concluída)

- `VideoPlayer.tsx` e `Slider.tsx`: **diff só em `className`** (conferido linha a linha). Painéis de
  carregando/reconectando em superfície com borda e spinner amarelo; aviso de trecho indisponível sem
  conexão com barra laranja; botão grande de reproduzir = bloco amarelo quadrado; painel de erro com
  barra vermelha no topo e mensagem em Archivo expandida; “Fim da aula/curso” com barra amarela na base,
  rótulos em mono e título expandido; tempo, velocidade, cache e dica do trilho em mono; botões
  pressionados (sem som, tela cheia) e menu de velocidade aberto em amarelo. Progresso continua amarelo
  e marcas de cache verdes (já vinham dos tokens da 5.1).
- `PlayerPage.tsx`: caminho e “Aula N de M” em mono; título da aula em Archivo expandida com marcadores
  em `Tag`; aula atual na lista lateral = aba na cor do fundo + barra amarela de 3 px + “Aula atual” em
  mono amarelo; materiais com `PlayerMaterialRow` (novo, `features/player/PlayerMaterialRow.tsx`).
- `MaterialRow` exportado por `CoursePage.tsx` deixou de ser usado (o arquivo da 5.6 aprovada não foi
  tocado) — remoção fica para a limpeza antes do commit da 5.9.
- Testes do player **sem alteração** (46 passam); `npm run verify`: 109/109.

## 5.8 — Telas secundárias (resultado; concluída)

- `review/ReviewPage.tsx`: `PageHeader`; carregando = `Skeleton`; erro = `ErrorState` com “Tentar
  novamente”; vazio = `EmptyState` (“Tudo classificado.”); categorias com título expandido + contagem
  em mono; tipo, nome original e localização em mono; confiança em `Tag` laranja.
- `catalog/DriveStructurePage.tsx`: “Voltar à biblioteca” com ícone (igual à página do curso);
  `PageHeader`; caminho em mono; linhas com metadados em mono; erro com `ErrorState` + nova tentativa
  (antes: só aviso); pasta vazia com `EmptyState`. Conteúdo limitado a 1152 px e centralizado (como 5.6).
- `settings/SettingsPage.tsx` e `library/LibrarySection.tsx`: `PageHeader`; títulos de seção
  expandidos; status da conta em mono com indicador quadrado; uso do cache em mono e barra reta;
  histórico e “Sobre” em mono.
- `library/FolderPicker.tsx`: barra azul de marca no topo do diálogo; rótulo + título expandido;
  fechar = `IconButton` (“Fechar”); caminho em mono; carregando = `Skeleton`; erro = `ErrorState`;
  sem subpastas = `EmptyState`.
- Novo `library/screens.test.tsx` (3). Testes existentes sem alteração. `npm run verify`: 112/112.
- Pendências para a limpeza da 5.9: `library/SyncPanel.tsx` (progresso/resultado da sincronização)
  continua no visual da 5.1/5.2 porque também aparece na página inicial aprovada (5.5) — decidir se
  entra; `MaterialRow` sem uso em `CoursePage.tsx` (da 5.7); Configurações usam 768 px de largura
  (formulário), Revisão/Estrutura 1152 px — diferença intencional.

### Revisão visual da 5.6 (aprovada)

Título das aulas alinhado ao título do módulo (coluna do número da aula 60 px; anexos acompanham) e
conteúdo da página limitado a 1152 px e centralizado na área à direita da barra lateral.

## 5.9 — Validação final e commit único

Limpeza das pendências:
- Imagem de terceiros fora do git: `assets/` no `.gitignore`; `covers.ts` com imagem opcional e bloco
  neutro; testes aceitam as duas formas (`src/test/cover-check.ts`) e `covers-fallback.test.tsx` força a
  ausência. Build e testes de capa conferidos também SEM o arquivo.
- `MaterialRow` sem uso removido de `CoursePage.tsx` (só esse trecho; layout da 5.6 intacto).
- `SyncPanel` alinhado ao sistema **só por classes** (textos e estrutura iguais): resultados com barra
  lateral de 3 px como o `Notice`, números em mono, progresso indeterminado = barra amarela pulsando
  (respeita movimento reduzido). Aparece só durante/após sincronizar; layout da página inicial (5.5)
  inalterado.

Validação no WebView2 real (81 cursos), via CDP:
- Início, curso, Revisão, Estrutura do Drive, Configurações e player em 1920×1080, 1280×800 e 960×600:
  nenhuma rolagem horizontal (18/18).
- Movimento reduzido: durações dos tokens 0 ms e animação de entrada 0 s.
- Teclado: 14 primeiras paradas de Tab na página inicial em ordem lógica, todas com o anel de foco
  amarelo de 2 px.
- `npm run verify`: tipos, tokens, 114/114 testes, build.

Pendências que seguem depois da Etapa 5 (não bloqueiam o commit):
- Capas definitivas “Sinal Humano” (5.4) — ferramenta de geração e custo ainda não decididos.
- Executável de release (`target/release`) e atalho da Área de Trabalho ainda são da Etapa 4:
  recompilar com `npm run tauri build` quando autorizado.
- Comportamento herdado da Etapa 3: navegar direto de um curso a outro pelo endereço reaproveita o
  estado dos módulos abertos (não ocorre no uso normal).
