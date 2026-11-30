# Architecture

XandynFlix is a Windows desktop app built with **Tauri 2**: a React/TypeScript interface running in
WebView2, and a Rust backend split into small crates. Every component below exists in the
repository; file paths are given so each box can be checked against the code.

## Components

```mermaid
flowchart LR
  subgraph UI["Frontend — WebView2 (src/)"]
    direction TB
    Pages["React 19 pages<br/>src/features/*"]
    Query["TanStack Query"]
    IPC["Typed IPC contract<br/>src/lib/ipc.ts"]
    Mock["Simulated backend<br/>src/lib/ipc-mock*.ts<br/>(browser + tests only)"]
    Video["HTML &lt;video&gt;"]
    Pages --> Query --> IPC
    IPC -.->|"outside Tauri"| Mock
  end

  subgraph App["Tauri app (src-tauri/)"]
    direction TB
    Cmds["39 commands<br/>auth · library · catalog<br/>player · progress · settings"]
    State["AppState<br/>src-tauri/src/state.rs"]
    Cmds --> State
  end

  subgraph Crates["Rust crates (crates/)"]
    direction TB
    Core["estudos-core<br/>auth · drive · proxy<br/>cache · range"]
    Sync["estudos-sync<br/>incremental sync engine"]
    Store["estudos-store<br/>SQLite, migrations,<br/>catalog views, progress"]
    Catalog["estudos-catalog<br/>pure parser/classifier"]
    Sync --> Core
    Sync --> Store
    Store --> Catalog
  end

  subgraph Local["Local machine"]
    direction TB
    DB[("SQLite<br/>%LOCALAPPDATA%/estudos-app/xandynflix.db")]
    Cache[("Block cache<br/>%LOCALAPPDATA%/estudos-app/cache")]
    Keyring[["Windows Credential Manager<br/>(refresh token)"]]
    Proxy["Streaming proxy<br/>127.0.0.1:random-port"]
  end

  subgraph Google["Google"]
    direction TB
    OAuth["OAuth 2.0<br/>(PKCE + loopback)"]
    Drive["Drive API v3<br/>files · changes · revisions"]
  end

  IPC -->|"invoke()"| Cmds
  Cmds -->|"events: sync://progress,<br/>sync://finished, catalog://classified"| IPC
  State --> Store
  State --> Sync
  State --> Core
  Store --> DB
  Core --> Keyring
  Core --> OAuth
  Core --> Drive
  Core --- Proxy
  Proxy --> Cache
  Proxy -->|"HTTP Range, by revision"| Drive
  Video -->|"HTTP Range requests"| Proxy
```

| Component | Path | Responsibility |
|---|---|---|
| Pages | `src/features/*` | auth, library, catalog, home, player, review, settings, explore, knowledge, trails, progress |
| IPC contract | `src/lib/ipc.ts` | Typed wrappers over `invoke()` and `listen()`; falls back to the simulated backend when not running inside Tauri |
| Simulated backend | `src/lib/ipc-mock.ts`, `ipc-mock-catalog.ts`, `ipc-mock-progress.ts` | Fictional library used by `npm run dev` and by the Vitest suites; never used by the packaged app |
| Tauri commands | `src-tauri/src/commands/*.rs` | Thin layer: validates input, resolves the active library, calls the crates |
| `estudos-core` | `crates/core` | OAuth (PKCE, loopback, keyring), Drive client, streaming proxy, block cache, Range parsing |
| `estudos-sync` | `crates/sync` | Full scan + incremental sync through the Drive Changes API |
| `estudos-store` | `crates/store` | SQLite access, versioned migrations, catalog views, progress/gamification rules |
| `estudos-catalog` | `crates/catalog` | Pure functions: name parsing, normalization, classification with confidence levels |
| `stage0`, `harness` | `crates/stage0`, `crates/harness` | Stage 0 diagnostic CLI and minimal WebView2 player, kept for regression (not part of the app) |

## Lesson playback

```mermaid
sequenceDiagram
  autonumber
  participant P as PlayerPage (React)
  participant T as Tauri commands
  participant X as Proxy (127.0.0.1)
  participant C as Block cache
  participant D as Google Drive

  P->>T: player_lesson / player_source(lessonId)
  T->>T: lesson must be a visible lesson of the active library
  T-->>P: proxy URL with per-session key (no token)
  P->>X: GET (Range: bytes=…)
  X->>X: check Host header and session key
  X->>C: blocks for (file, revision)?
  alt cached
    C-->>X: blocks
  else not cached
    X->>D: revisions/{rev}?alt=media (Range)
    D-->>X: bytes (streamed with backpressure)
    X->>C: store complete blocks under the revision key
  end
  X-->>P: 206 Partial Content
  loop every ~15 s and on each state change
    P->>T: progress_pulse(session, seq, playing, position, played segment)
  end
```

The access token is used only inside the Rust process; the interface never receives it.

## Library sync

```mermaid
sequenceDiagram
  autonumber
  participant UI as Library screen
  participant T as library commands
  participant S as estudos-sync
  participant D as Drive API
  participant DB as estudos-store (SQLite)

  UI->>T: sync_start
  T->>S: run (cancellable)
  alt full sync (first time, or saved token refused)
    S->>D: changes/startPageToken (T0) before scanning
    S->>D: scan the folder tree into memory (files.list)
    S->>D: changes.list since T0 (what changed during the scan)
  else incremental sync
    S->>D: changes.list from the saved token (all pages)
  end
  S-->>UI: sync://progress (at most ~5 events/s)
  S->>DB: commit items + new token + run record in ONE transaction
  T->>DB: classify the library (estudos-catalog), own transaction
  T-->>UI: catalog://classified, then sync://finished
  Note over S,DB: failure or cancel before the commit leaves catalog and token untouched
```

## Data model (SQLite)

Migrations live in `crates/store/src/migrations/` and are embedded in the binary. Each one runs in
a transaction; an existing database is backed up (`xandynflix.bak-v<N>`) before an upgrade, and a
database newer than the app is refused.

| Migration | Tables |
|---|---|
| `0001_init.sql` | `schema_migrations`, `settings` |
| `0002_catalog.sql` | `library_roots`, `drive_items`, `sync_state`, `sync_runs` |
| `0003_classification.sql` | `catalog_nodes`, `catalog_overrides`, `classification_state`, `classification_runs` |
| `0004_progress.sql` | `watch_sessions`, `lesson_progress`, `daily_activity`, `xp_events`, `achievements` |

## Where to read more

- Streaming validation and measured results: [`stage0.md`](stage0.md)
- App base, persistence and auth decisions: [`stage1.md`](stage1.md)
- Sync and Changes API semantics: [`stage2.md`](stage2.md)
- Classifier rules: [`stage3-plan.md`](stage3-plan.md)
- Player, cache consistency, proxy restrictions: [`stage4-plan.md`](stage4-plan.md)
- Visual identity: [`stage5-plan.md`](stage5-plan.md)
- Progress and gamification: [`stage6.md`](stage6.md)
- Knowledge areas and trails: [`stage7.md`](stage7.md)
