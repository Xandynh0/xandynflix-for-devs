# Etapa 7 — Organização do conhecimento: áreas, classificação e trilhas

> Documento escrito **depois** da implementação, a partir do código, dos comentários de cabeçalho
> e dos testes presentes no repositório em 30/11/2026. Não houve `stage7-plan.md` versionado.
> Os comentários do código registram que a classificação e as trilhas foram **aprovadas pela
> curadoria** (várias trilhas com a data 26/11/2026); o inventário de cursos usado nessa curadoria
> fica fora do repositório (`private/`, ignorado pelo Git).
>
> Estado no Git: **implementado e testado, ainda não commitado**.

## O que a etapa entrega

- **8 áreas de conhecimento fixas** (`src/features/knowledge/areas.ts`), com ids estáveis usados na
  URL (`/areas/:id`, `?area=…&subarea=…`). Quatro têm cursos (Tecnologia e Programação,
  Inteligência Artificial, Design e Criatividade, Negócios e Finanças); quatro aparecem como
  "Em breve" (Ciência e Matemática, Engenharia e Indústria, Humanidades, Idiomas e Comunicação).
- **Classificação de 125 cursos** (`courses.ts`): área principal, subárea, áreas secundárias e
  nível. 119 visíveis + 6 indisponíveis (pastas sem vídeos: XF-089, XF-095 a XF-099). 77 cursos
  visíveis têm nível avaliado; os demais ficam com nível `null` ("ainda não avaliado"). Uma única
  área secundária aprovada (XF-087 → Negócios e Finanças).
- **9 trilhas de aprendizagem** (`src/features/knowledge/trails/`): Fundamentos de Programação,
  Desenvolvimento Front-End, Back-End Java e APIs, Banco de Dados, Pentest e Segurança Ofensiva,
  Segurança de Aplicações, Segurança em Nuvem, UI Design e Figma, UX Design.
- **Trilha seguida:** o usuário segue uma trilha "atual"; ela aparece em "Sua trilha" no início e
  em "Trilhas em andamento" na página Progresso.
- **Navegação:** páginas Explorar, Área, Trilhas e Trilha; filtros de área/subárea no catálogo;
  busca que encontra trilhas e áreas; bloco "Faz parte de" e localização Área › Subárea na página
  do curso.

## Decisões arquiteturais (sustentadas pelo código)

1. **Somente códigos XF no repositório.** Cursos são referenciados por `XF-NNN` (número do curso +
   ordinal para números repetidos, ex.: `XF-031B`). Títulos e ids do Drive nunca entram no código;
   o título exibido vem do catálogo em tempo de execução. Um teste garante que o inventário privado
   não está dentro de `src/`.
2. **Classificação ≠ disponibilidade.** A tabela diz onde o curso se encaixa; se ele está disponível
   vem do catálogo real (backend). Curso classificado e sem vídeos aparece como indisponível e
   nunca é obrigatório numa trilha.
3. **Curso novo não entra automaticamente:** aparece como "Não classificado" até a tabela ser
   atualizada; trilhas exigem nova aprovação da curadoria para mudar.
4. **Nível pertence ao curso; papel pertence à trilha.** O mesmo curso pode ser obrigatório numa
   trilha e complementar em outra, mas tem um único nível.
5. **Vocabulário de trilhas** (definido em `model.ts`): etapa obrigatória, alternativa (concluir um
   caminho basta), ordem livre, complementar, pré-requisito técnico, conhecimento exigido,
   precedência de curadoria, recomendado.
6. **Transparência sobre lacunas.** Todas as 9 trilhas têm status `com_lacunas` e avisos de conteúdo
   ausente no catálogo; nada é apresentado como completo quando não é.
7. **Conclusão de trilha só com progresso real** (dados da Etapa 6); sem dados, nada é marcado.
8. **Sem tabela nova nem migração.** A trilha seguida é gravada na tabela `settings` existente
   (chave `followed_trail`, slug validado) e nunca toca em progresso, XP, conquistas ou sessões.
   Cursos indisponíveis são lidos das pastas que o classificador já ignora (`NO_MEDIA`/`EMPTY_FOLDER`),
   expondo apenas o **número** do curso.

## Banco de dados e migrações

Nenhuma migração nesta etapa. Uso da tabela `settings` (migração v1) para `followed_trail`.

## Backend

| Item | Onde |
|---|---|
| `catalog_unavailable` — números dos cursos sem vídeos na raiz | `src-tauri/src/commands/catalog.rs`, `crates/store/src/knowledge.rs` |
| `trail_followed_get` / `trail_follow_set` | idem |
| `leading_course_number` — exige o padrão "NN - Nome" (evita confundir "50 cursos") | `crates/store/src/knowledge.rs` |
| `valid_trail_slug` — minúsculas, dígitos e hífens, até 64 caracteres | idem |

## Interface

| Tela/peça | Arquivo |
|---|---|
| Explorar (cartazes das áreas) | `src/features/explore/ExplorePage.tsx`, `AreaArt.tsx` |
| Página da área | `src/features/explore/AreaPage.tsx` |
| Busca por trilhas e áreas | `src/features/explore/SearchMatches.tsx` |
| Trilhas e trilha | `src/features/trails/TrailsPage.tsx`, `TrailPage.tsx`, `TrailCard.tsx`, `FollowButton.tsx` |
| Trilhas em andamento (Progresso) | `src/features/trails/TrailsInProgress.tsx` |
| Sua trilha (Início) | `src/features/home/YourTrail.tsx` |
| Conhecimento na página do curso | `src/features/catalog/CourseKnowledge.tsx` |
| Leitura combinada catálogo + classificação | `src/features/knowledge/useKnowledge.ts` |

## Critérios de aceitação (expressos como testes automatizados)

Os testes de `knowledge.test.ts` são numerados (1–13) conforme uma lista de verificações da
curadoria; essa lista em si não está no repositório.

| Suíte | Testes | Exemplos do que garante |
|---|---|---|
| `src/features/knowledge/knowledge.test.ts` | 17 | todos os códigos classificados sem repetição; subárea pertence à área; distribuição 119 + 6; 77 com nível; sem ciclos nem pré-requisito depois do curso; caminhos alternativos concluem a etapa; inventário privado fora de `src/` |
| `src/features/trails/trails.test.tsx` | 16 | nove trilhas na ordem e com o número de etapas aprovado; só códigos XF válidos; nenhum título de curso nos dados; conclusão só com progresso real |
| `src/features/explore/explore.test.tsx` | 12 | áreas vazias como "Em breve"; filtros na URL; seguir/trocar/deixar de seguir sem tocar no progresso; slug salvo inexistente é ignorado |
| `crates/store/tests/knowledge.rs` | 2 | lista só os números dos cursos sem vídeos; seguir/trocar/deixar de seguir sem tocar no progresso |
| testes unitários em `knowledge.rs` | 2 | número do curso no nome da pasta; validação de slug |

## Limitações conhecidas

- **A classificação e as trilhas descrevem uma biblioteca específica** (o inventário de 125 cursos
  do autor). Numa biblioteca diferente, os códigos XF não correspondem aos mesmos conteúdos; os
  cursos aparecerão como "Não classificado" ou com classificação incorreta. O mecanismo é genérico,
  os dados não.
- Classificação e trilhas são **dados no código**: alterá-las exige nova versão do app.
- 42 cursos visíveis ainda sem nível avaliado; 4 das 8 áreas sem cursos.
- Todas as trilhas estão marcadas "com lacunas" de conteúdo.
- Depende do padrão de nome de pasta "NN - Nome" para ligar pastas a códigos.
