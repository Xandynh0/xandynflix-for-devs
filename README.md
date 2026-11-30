# XandynFlix

[![CI](https://github.com/Xandynh0/xandynflix-for-devs/actions/workflows/ci.yml/badge.svg)](https://github.com/Xandynh0/xandynflix-for-devs/actions/workflows/ci.yml)

**A desktop study platform that turns a folder of video courses on your own Google Drive into an
organized, streamable library — with progress tracking, learning trails and offline cache.**

Built with **Tauri 2 · Rust · React 19 · TypeScript · SQLite**. Windows desktop app; the interface
is in Brazilian Portuguese.

> **Status:** personal portfolio project under active development. No installer or release has been
> published yet. See [Known limitations](#known-limitations).

---

## The problem

Video courses stored in Google Drive are hard to study from: Drive shows folders, not courses;
the web player doesn't remember where you stopped; there is no notion of modules, progress or
what to study next; and every seek re-downloads data.

XandynFlix reads a library folder from your Drive (**read-only**), recognizes the
course → module → lesson structure from folder and file names, and plays lessons through a local
streaming proxy with an on-disk cache, while keeping all study data on your machine.

## Screenshots

All screenshots were captured in **mock mode** (`npm run dev`, simulated backend with a fictional
library). They contain no real Drive data. Course covers show the neutral placeholder block because
no final cover images are in the repository yet.

| Home | Course |
|---|---|
| ![Home with "continue watching" and the course library](docs/screenshots/home.png) | ![Course page with modules, lessons and progress](docs/screenshots/course.png) |
| **Explore — knowledge areas** | **Learning trails** |
| ![Knowledge areas](docs/screenshots/explore.png) | ![Learning trails grouped by area](docs/screenshots/trails.png) |
| **Progress** | **Classification review** |
| ![Daily goal, streak, level and last 14 days](docs/screenshots/progress.png) | ![Items the classifier could not place with confidence](docs/screenshots/review.png) |

## Features

**Google Drive integration**
- Google sign-in with OAuth 2.0 for installed apps (PKCE + loopback redirect), `drive.readonly` scope.
- Pick a library folder; full sync followed by **incremental sync through the Drive Changes API**,
  cancellable, committed atomically.

**Catalog**
- Automatic course / module / lesson / material classification from the folder structure, with
  confidence levels and stable reason codes.
- A **Review** screen lists what could not be classified with confidence (read-only).
- Search, filters by duration, area and subarea, and a raw Drive-structure view.

**Player**
- Streams lessons through a **local HTTP Range proxy** with a block cache (LRU, size limit
  configurable from 0 to 500 GB, default 2 GB).
- Resume position, next/previous lesson, playback speed, fullscreen, lesson materials (PDFs).
- Automatic recovery from network errors (bounded retries), offline playback of cached ranges,
  and a warning when a file changed on Drive since the last sync.

**Progress and gamification** — [stage 6](docs/stage6.md)
- Lesson progress based on the ranges actually played (≥ 90% completes a lesson; skipping to the
  end does not).
- Daily goal (60 min of real playback, day turns at 04:00), streaks, XP, levels and 18 achievements.

**Knowledge organization** — [stage 7](docs/stage7.md)
- 8 knowledge areas, curated classification of the course inventory, and 9 learning trails with
  required steps, alternative paths, free-order steps and complementary courses.
- Follow a trail and see the next course on the home page.

## Tech stack

| Layer | Technologies |
|---|---|
| Desktop shell | Tauri 2 (WebView2 on Windows), NSIS bundle target configured |
| Backend | Rust 2021 workspace: tokio, reqwest (rustls), axum, rusqlite (bundled SQLite), keyring |
| Frontend | React 19, TypeScript 5.8 (strict), Vite 6, Tailwind CSS 4, TanStack Query 5, React Router 7 |
| Tests | `cargo test` (unit + integration with mocked Drive), Vitest 3 + Testing Library + jsdom |

## Architecture

```mermaid
flowchart LR
  UI["React UI<br/>src/features/*"] -->|"typed invoke()<br/>src/lib/ipc.ts"| CMD["Tauri commands<br/>src-tauri/"]
  CMD -->|"events"| UI
  CMD --> STORE["estudos-store<br/>SQLite"]
  CMD --> SYNC["estudos-sync"]
  CMD --> CORE["estudos-core<br/>auth · drive · proxy · cache"]
  SYNC --> CORE
  SYNC --> STORE
  STORE --> CAT["estudos-catalog<br/>classifier"]
  VIDEO["&lt;video&gt;"] -->|"HTTP Range"| PROXY["Local proxy<br/>127.0.0.1"]
  CORE --- PROXY
  PROXY --> CACHE[("Block cache")]
  PROXY -->|"Range by revision"| DRIVE["Google Drive API"]
  CORE --> DRIVE
  CORE --> KEY[["Windows Credential<br/>Manager"]]
```

Full diagrams (components, playback sequence, sync sequence) and the database schema are in
**[docs/architecture.md](docs/architecture.md)**.

```
crates/
  core/       OAuth, Drive client, streaming proxy, block cache, HTTP Range
  store/      SQLite, versioned migrations, catalog views, progress and gamification rules
  catalog/    pure name parser and classifier
  sync/       full + incremental sync engine
  stage0/     Stage 0 diagnostic CLI (kept for regression; not part of the app)
  harness/    minimal WebView2 player used in Stage 0 (not part of the app)
src-tauri/    Tauri app: state, 39 IPC commands, error mapping
src/          React app (features/, components/ui, lib/ipc.ts, styles/tokens.css)
docs/         architecture, stage documents, screenshots
scripts/      design-token checker
```

## Security and privacy

What the code does today (each item can be checked in the referenced files):

- **Read-only Drive access** — the only OAuth scope is `drive.readonly` (`crates/core/src/auth.rs`).
- **No secrets in the repository.** Each user supplies their own OAuth client JSON; it is stored in
  `%APPDATA%\estudos-app\`, outside the project. `.gitignore` also excludes `client_secret*.json`,
  `token*.json`, `*.pem`, `*.key`, `.env*` and local databases.
- **Refresh token in the Windows Credential Manager** (`keyring`); the access token stays inside the
  Rust process and never crosses the IPC boundary (a UI test asserts the DOM contains no token-like
  strings).
- **Hardened local proxy** (`crates/core/src/proxy.rs`): listens only on `127.0.0.1` on a random
  port, requires a random per-session key in the URL, checks the `Host` header (anti DNS-rebinding),
  has no listing route, serves only lessons of the active library, and does not log ids, URLs or
  tokens.
- **Restrictive Content Security Policy** (`src-tauri/tauri.conf.json`): scripts only from the app,
  media and fetch only to `127.0.0.1`; the window is granted three permissions.
- **Study data stays local** in SQLite under `%LOCALAPPDATA%\estudos-app\`.
- **Public-repository hygiene:** courses are referenced only by neutral codes (`XF-NNN`) — no course
  titles, Drive ids or third-party images are committed; tests enforce part of this.

## Requirements

- **Windows 10/11** with Microsoft Edge **WebView2** (development and validation were done only on
  Windows; the keyring backend is configured for Windows).
- **Rust** stable toolchain (MSVC) and the [Tauri 2 prerequisites for Windows](https://v2.tauri.app/start/prerequisites/).
- **Node.js and npm** (no version is pinned in the repository).
- A **Google account** and a **Google Cloud project** where you create your own OAuth client.

## Google OAuth setup

You need your own OAuth client; none is shipped with the project.

1. In the [Google Cloud Console](https://console.cloud.google.com/), create a project.
2. **APIs & Services → Library →** enable the **Google Drive API**.
3. **Google Auth Platform:**
   - *Branding:* app name and support e-mail.
   - *Audience:* **External**; add your account as a test user. While the app is in *Testing*
     status Google expires the login after 7 days; publishing the app to *In production* avoids
     that (no verification submission is needed for personal use — Google shows an
     "unverified app" warning on first login).
   - *Data access:* add the scope `https://www.googleapis.com/auth/drive.readonly`.
   - *Clients:* **Create client → Desktop app**, then download the JSON.
4. Provide the JSON in one of three ways:
   - import it from the app's first-run screen (native file picker; the app validates that it is a
     Desktop-app client and copies it to `%APPDATA%\estudos-app\client_secret.json`), or
   - place it there yourself, or
   - point the `ESTUDOS_CLIENT_SECRET` environment variable to it.

The client JSON identifies the app; it is not your password. Never commit it.

## Install and run

```powershell
npm install
npm run tauri dev        # desktop app with hot reload (Rust backend + React UI)
```

**UI only, in the browser, with fictional data** (no Google account needed):

```powershell
npm run dev
# open http://localhost:1420/#/dev/demo?progresso=1
```

`/dev/demo` loads the simulated backend with a fictional library. Options: `progresso=1` (sample
progress), `offline=1`, `conta=desconectado` (sign-in screen), `conta=sem-config` (OAuth client
setup screen). Dev pages are excluded from production builds.

## Tests

| Command | What it runs |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run check:tokens` | fails if any hard-coded color exists outside `src/styles/tokens.css` |
| `npm test` | Vitest suites (UI flows against the simulated backend) |
| `npm run build` | type check + production frontend build |
| `npm run verify` | all four above, in order |
| `cargo test --workspace` | Rust unit and integration tests (Drive is mocked; databases are in-memory or temporary) |

No test touches a real Google account or the user's database.

**Continuous integration:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs
`npm run typecheck`, `npm run check:tokens`, `npm test`, `npm run build` and
`cargo test --workspace --locked` on `windows-latest` for every push to `main` and every pull
request. It uses no secrets. One privacy test (it scans the knowledge, trail and cover data for real
course titles) needs the private course inventory, which is never committed; it runs only on the
author's machine and is reported as skipped elsewhere, including CI.

## Validation results

**Automated** (run on 2026-11-30, working tree including stages 6–7):

| Check | Result |
|---|---|
| `npm run typecheck` | passed |
| `npm run check:tokens` | passed |
| `npm test` | **219 / 219** tests, 24 files (on a clean clone: 218 passed, 1 skipped — see CI note above) |
| frontend production build | passed (warning: main chunk 530 kB) |
| `cargo test --workspace` | **138 / 138** tests |
| `npm audit --omit=dev` | 0 vulnerabilities |

**Streaming against a real Google Drive** (Stage 0, measured on 2026-11-24 with a 376 MB lesson;
single environment, not a benchmark suite — details and raw JSON in
[docs/stage0.md](docs/stage0.md) and `docs/stage0-results/`):

| Test | Target | Measured |
|---|---|---|
| Start, cold cache | < 2 s | 1.1–1.2 s |
| Reopen, cached | < 200 ms | 4 ms, 0 bytes from Drive |
| Seek (median) | < 1.5 s | 0.89–0.99 s (max 1.12 s) |
| Abandoned request | 0 bytes after abandon | 0 bytes |
| Expired access token | refresh and continue | 401 → refresh → 206 in 1.9 s |
| Proxy with wrong key / forged Host | 404 | 404 / 404 |

## Known limitations

- **Windows only**, validated on a single machine; no installer has been built yet.
- **No final course covers** yet — the cover mechanism exists, the images do not.
- **Disconnect does not revoke** the authorization at Google; it removes the local credential only.
- Offline mode, OAuth-client import through the UI and a network drop during sync were validated
  only against the simulated backend, not the real one.
- "Shared with me" and shared drives are out of scope.
- Classification relies on folder naming conventions (e.g. `NN - Course`, `Mod NN - …`,
  `N.N - Lesson`); unusual structures end up in the Review screen.
- The curated areas and trails (stage 7) describe the author's own course inventory; on a different
  library those codes will not match and courses appear as unclassified.
- Interface available in Portuguese only.
- With npm 11, `npm install` blocks esbuild's `postinstall`; the build works without it
  ([stage 1 notes](docs/stage1.md)).
- No license has been chosen yet.

## Engineering log

The project was built in stages. Each stage document records the decisions, the acceptance
criteria, what was tested and what remained open.

| Stage | Topic | Document |
|---|---|---|
| 0 | Validate Drive streaming (proxy, cache, Range, token refresh) against a real library | [stage0.md](docs/stage0.md) |
| 1 | App base: persistence, migrations, OAuth through the UI, settings, design tokens | [stage1.md](docs/stage1.md) |
| 2 | Library selection and read-only sync (Changes API) | [stage2.md](docs/stage2.md) |
| 3 | Catalog and classifier rules | [stage3-plan.md](docs/stage3-plan.md) |
| 4 | Player, cache consistency, proxy restrictions, error recovery | [stage4-plan.md](docs/stage4-plan.md) |
| 5 | Visual identity | [stage5-plan.md](docs/stage5-plan.md) |
| 6 | Progress, study time and gamification | [stage6.md](docs/stage6.md) |
| 7 | Knowledge areas, classification and learning trails | [stage7.md](docs/stage7.md) |
| — | Architecture overview | [architecture.md](docs/architecture.md) |
| — | Cover naming rules | [covers.md](docs/covers.md) |

Stage documents are written in Portuguese. Stages 6 and 7 were documented after implementation,
from the code and tests.

## How this project was built

XandynFlix was developed with **active AI assistance (Claude Code)** used as an engineering tool
for implementation, tests and documentation. The human role is recorded in the repository itself:

- **Planning and decisions** — stage documents keep explicit "approved decisions" sections
  (stages 2, 3 and 5, for example), and the Stage 5 plan states that each sub-stage only starts
  after approval.
- **Explicit acceptance criteria** — Stage 0 defines numeric targets for every streaming test
  (table above) and the Stage 4 plan has its own acceptance-criteria section.
- **Validation against a real Google Drive library** — the Stage 0, 1 and 2 documents record runs
  against real data, separate from the automated tests.
- **Curation** — the course classification and the nine learning trails are marked in the code as
  approved by curation; the private inventory they were built from is kept out of the repository.
- **Privacy rules for a public repository** — neutral course codes, no third-party images, no Drive
  ids, enforced partly by tests.

---

## Resumo em português

O **XandynFlix** é um aplicativo desktop (Windows) que transforma uma pasta de cursos em vídeo do
seu próprio Google Drive numa biblioteca organizada: reconhece cursos, módulos e aulas pela
estrutura de pastas, reproduz as aulas por um **proxy local de streaming com cache** (HTTP Range) e
guarda progresso, metas de estudo, conquistas e trilhas de aprendizagem num banco **SQLite local**.

- **Tecnologias:** Tauri 2, Rust (tokio, axum, reqwest, rusqlite), React 19, TypeScript, Vite,
  Tailwind CSS 4.
- **Segurança:** acesso somente leitura ao Drive; OAuth com PKCE; refresh token no Gerenciador de
  Credenciais do Windows; nenhum segredo no repositório; proxy restrito a `127.0.0.1` com chave por
  sessão.
- **Testes:** 219 testes de interface (Vitest) e 138 testes Rust, todos passando em 30/11/2026;
  streaming validado com um Google Drive real na Etapa 0.
- **Como rodar:** `npm install` e `npm run tauri dev`; para ver só a interface com dados fictícios,
  `npm run dev` e abrir `/#/dev/demo?progresso=1`.
- **Processo:** desenvolvido em etapas com **auxílio ativo de IA (Claude Code)**; decisões,
  critérios de aceite, validação com dados reais e curadoria estão registrados em `docs/`.
- **Estado:** em desenvolvimento; ainda sem instalador e sem licença definida.
