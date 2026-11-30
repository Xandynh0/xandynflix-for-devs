# Etapa 1 — Base do aplicativo

Escopo: esqueleto do app final (Tauri 2 + React + TypeScript + Tailwind), SQLite com
versionamento de schema, login Google pela interface e integração do núcleo validado na
Etapa 0. **Fora do escopo** (próximas etapas): seleção de pastas, sincronização do
catálogo, classificação de cursos, player e progresso.

## Como rodar

```powershell
npm install
npm run tauri dev        # app com recarga automática
npm run verify           # tipos + tokens + testes + build do frontend
cargo test --workspace   # núcleo, store, app (contratos) e regressão da Etapa 0
npm run dev              # só a interface no navegador, com backend simulado
```

## Estrutura

| Caminho | Papel |
|---|---|
| `crates/core` | Núcleo da Etapa 0 (inalterado, exceto `DriveClient::about_user`, aditivo) |
| `crates/store` | SQLite: migrações versionadas, backup antes de migrar, settings em JSON |
| `src-tauri` | Backend do app: estado, sessão Google, proxy, comandos IPC |
| `src/styles/tokens.css` | Única fonte de cores/tipografia/raios/sombras/movimento |
| `src/lib/ipc.ts` | Contrato tipado com o backend (+ `ipc-mock.ts` para navegador/testes) |
| `src/features/auth` | Configuração do cliente OAuth, conexão, cancelamento |
| `src/features/settings` | Conta, cache (uso, limite, limpar), informações do app |
| `src/features/home` | Início provisório (esqueleto do catálogo) |
| `scripts/check-design-tokens.mjs` | Falha o build se houver cor fixa fora dos tokens |
| `crates/stage0`, `crates/harness` | Ferramentas da Etapa 0, mantidas para regressão |

## Decisões técnicas

### Persistência (`crates/store`)
- Banco em `%LOCALAPPDATA%\estudos-app\xandynflix.db`.
- `PRAGMA user_version` + tabela `schema_migrations` (auditoria). Migrações são arquivos
  `.sql` embutidos, aplicados em ordem, **cada uma numa transação** — falhou, nada muda.
- Antes de migrar um banco existente: backup consistente via API de backup do SQLite
  (`xandynflix.bak-v<N>`).
- Banco de versão mais nova que o app é recusado (protege contra downgrade).
- `quick_check` na abertura; WAL + `synchronous=NORMAL` + `busy_timeout` 5 s.
- Schema v1 mínimo: `schema_migrations`, `settings` (valor JSON com `CHECK(json_valid)`).
  Catálogo e progresso entram como migrações novas nas Etapas 2 e 5.

### Autenticação pela interface
- A interface só conhece `AuthStatus` (`needs_client_config` | `signed_out` | `signed_in`
  com nome/e-mail/offline). **Nenhum token atravessa o IPC**; o teste de fluxo verifica
  que o DOM não contém `ya29.`, `refresh_token`, `client_secret` ou `access_token`.
- Login: comando `auth_login` abre o navegador (PKCE + loopback do núcleo) e aguarda;
  `auth_cancel_login` interrompe. Refresh token no Gerenciador de Credenciais do Windows.
- Sem internet na abertura: entra em **modo offline** com a última conta conhecida
  (salva em `settings`); barra de aviso com "Tentar novamente".
- Autorização revogada (`invalid_grant`): a credencial é apagada e a tela de conexão
  explica o motivo.
- Falta do `client_secret.json`: tela de configuração com seletor de arquivo nativo; o
  JSON é validado (tipo "App para computador") e copiado para `%APPDATA%\estudos-app`.
- Desconectar: confirmação na própria interface; remove credencial, conta salva e cache.

### Integração do núcleo
- Ao conectar, o backend cria `DriveClient` e sobe o proxy de streaming (127.0.0.1) com o
  cache em blocos — mesma configuração validada na Etapa 0. Limite do cache vem do banco
  (padrão 2 GB), ajustável de 0 (só streaming) a 500 GB, aplicado na hora.
- Conexões concorrentes são serializadas (evita dois proxies em paralelo).

### Interface e identidade visual
- Tailwind v4 com a paleta padrão **desativada** (`--color-*: initial`): só existem os
  utilitários semânticos (`bg-canvas`, `bg-surface`, `text-fg-muted`, `bg-accent`...).
- Todos os valores visuais em `src/styles/tokens.css` como variáveis `--xf-*`. A paleta é
  **provisória**: trocar a identidade XandynFlix = editar esse arquivo.
- `npm run check:tokens` (também dentro de `npm run verify` e testado em `vitest`)
  rejeita hex, `rgb()/oklch()/…`, cores arbitrárias e a paleta padrão do Tailwind.
- Fonte Manrope empacotada localmente (funciona offline; CSP sem CDNs).
  *Nota posterior: substituída na Etapa 5 por Archivo Variable e JetBrains Mono, também
  empacotadas localmente (ver `stage5-plan.md`).*
- Animações discretas e desligadas com `prefers-reduced-motion`.
- CSP de produção restrita: `script-src 'self'`, mídia e `fetch` só para `127.0.0.1`.

### Versões
Fixadas em versões estáveis conhecidas (exatas em `package.json`/`Cargo.lock`): React 19,
React Router 7, TanStack Query 5, Vite 6, TypeScript 5.8, Tailwind 4, Vitest 3, Tauri 2,
rusqlite 0.32. Versões maiores mais novas (Vite 8, TS 7, Router 8) ficam para uma
atualização controlada.

## Testes executados

| Suíte | Resultado |
|---|---|
| `crates/store` (7): banco novo, persistência, recusa de schema novo, rollback atômico, upgrade com backup, backup consistente, `json_valid` | ✅ |
| `src-tauri` (2): contrato JSON `AuthStatus` ↔ TypeScript; conta no banco | ✅ |
| `crates/core` (5) — regressão da Etapa 0 | ✅ |
| Vitest (7): formatação, verificador de tokens (detecta e aprova), fluxo completo de UI | ✅ |
| `npm run verify` (tipos, tokens, testes, build) | ✅ |
| Harness WebView2 (regressão): tocando em 187 ms, +0 MB após pausar | ✅ |
| App real (`tauri dev`) com a conta Google: banco v1 criado, sessão restaurada do cofre, proxy ativo, tela inicial com nome da conta | ✅ |

## Validação real (24/11/2026) — aprovada

- Aplicativo desktop abre corretamente (`npm run tauri dev` e `.exe` portátil).
- Autenticação Google pela interface; desconexão e reconexão pela interface
  (credencial removida/recriada no cofre do Windows e conta no banco, observado externamente).
- Credencial persistida no Gerenciador de Credenciais do Windows.
- Sessão persiste após fechar e reabrir (verificado com o `.exe` de release).
- Executável portátil: `npx tauri build --no-bundle` → `target/release/xandynflix.exe` (~17 MB).

## Pendências conhecidas
- Revogar a autorização no Google ao desconectar (hoje só remove a credencial local).
- Validar o modo offline com o backend real (validado apenas com o backend simulado).
- Testar a importação do `client_secret.json` pela interface com o backend real.
- Instalador NSIS, ícone e paleta definitivos.
- `npm install` com npm 11 bloqueia o `postinstall` do esbuild; o build funciona sem ele.
