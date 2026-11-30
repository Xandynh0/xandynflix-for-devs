# Capas dos cursos (Sinal Humano)

Capas definitivas do XandynFlix. Esta pasta vai para o repositório público, então:

- **Nome = só o código do curso**: `xf-001.webp` … `xf-124.webp`, e `xf-031b.webp` para o
  **segundo** curso de número 31 (o de Programação). Nunca o título do curso nem ids do Drive.
- **Somente imagens próprias** (geradas para o projeto). Nada de imagens de terceiros sem licença.
- **Formato**: 16:9, 1280×720, WebP (ou AVIF/JPEG/PNG), até **400 KB** por arquivo.
- **Composição**: rosto no terço superior (o recorte padrão é `50% 40%` no card e `50% 35%` no
  hero). Se alguma capa precisar de outro enquadramento, ajuste em
  `src/features/catalog/cover-focus.ts`.

O app usa a capa do curso quando o arquivo existe. Curso sem arquivo mostra o bloco neutro.
Enquanto **nenhuma** capa existir aqui, o app usa a imagem provisória local (`assets/`, fora do git).

Os testes (`src/features/catalog/covers.test.tsx`) recusam arquivos com nome fora do padrão,
extensão não permitida, tamanho acima do limite ou código fora do acervo inventariado
(`xf-001` a `xf-124`, mais `xf-031b`; o limite é a constante `CATALOG_MAX` do teste e só deve
subir quando novos cursos entrarem no inventário).

Mapeamento de códigos e categorias: `docs/covers.md`.
