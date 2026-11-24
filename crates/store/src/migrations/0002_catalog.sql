-- v2: biblioteca (raiz no Drive), catálogo sincronizado e histórico de sincronizações.
-- Nada aqui guarda conteúdo de arquivos: apenas metadados lidos da Drive API.

CREATE TABLE library_roots (
    id              INTEGER PRIMARY KEY,
    drive_id        TEXT    NOT NULL UNIQUE,
    name            TEXT    NOT NULL,
    -- 1 = raiz em uso. Raízes antigas ficam com 0 e mantêm o catálogo (recuperáveis).
    active          INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    -- 0 = pasta apagada/na lixeira/sem acesso na última verificação.
    available       INTEGER NOT NULL DEFAULT 1 CHECK (available IN (0, 1)),
    added_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deactivated_at  TEXT
);
-- No máximo uma raiz ativa.
CREATE UNIQUE INDEX library_roots_one_active ON library_roots (active) WHERE active = 1;

-- Catálogo: um registro por item do Drive dentro de cada raiz.
-- A chave inclui a raiz: o mesmo arquivo pode existir no catálogo de uma raiz antiga (inativa).
CREATE TABLE drive_items (
    root_id             INTEGER NOT NULL REFERENCES library_roots (id),
    drive_id            TEXT    NOT NULL,
    parent_drive_id     TEXT,             -- NULL apenas para a própria raiz
    name                TEXT    NOT NULL,
    mime_type           TEXT    NOT NULL,
    kind                TEXT    NOT NULL, -- calculado: folder, video, pdf, image, ...
    size                INTEGER,          -- Drive: ausente para pastas e atalhos
    md5                 TEXT,             -- Drive: só arquivos binários
    modified_time       TEXT,
    head_revision_id    TEXT,             -- Drive: só arquivos binários
    extension           TEXT,
    duration_ms         INTEGER,          -- Drive: videoMediaMetadata (pode demorar após upload)
    width               INTEGER,
    height              INTEGER,
    can_download        INTEGER,
    shortcut_target_id  TEXT,             -- atalhos são registrados, não seguidos
    first_seen_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    deleted_at          TEXT,             -- marcação de remoção (o registro é preservado)
    PRIMARY KEY (root_id, drive_id)
) WITHOUT ROWID;
CREATE INDEX drive_items_parent ON drive_items (root_id, parent_drive_id) WHERE deleted_at IS NULL;
CREATE INDEX drive_items_kind ON drive_items (root_id, kind) WHERE deleted_at IS NULL;

-- Estado da sincronização por raiz. O marcador só é gravado junto com um catálogo confirmado.
CREATE TABLE sync_state (
    root_id             INTEGER PRIMARY KEY REFERENCES library_roots (id),
    changes_token       TEXT,
    last_success_at     TEXT,
    last_full_sync_at   TEXT
);

CREATE TABLE sync_runs (
    id              INTEGER PRIMARY KEY,
    root_id         INTEGER NOT NULL REFERENCES library_roots (id),
    requested_mode  TEXT    NOT NULL CHECK (requested_mode IN ('full', 'incremental')),
    effective_mode  TEXT             CHECK (effective_mode IN ('full', 'incremental')),
    status          TEXT    NOT NULL CHECK (status IN ('running', 'success', 'failed', 'cancelled', 'interrupted')),
    started_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    finished_at     TEXT,
    folders         INTEGER,
    files           INTEGER,
    videos          INTEGER,
    bytes           INTEGER,
    added           INTEGER,
    updated         INTEGER,
    moved           INTEGER,
    removed         INTEGER,
    restored        INTEGER,
    changes_seen    INTEGER,
    requests        INTEGER,
    note            TEXT,
    error_code      TEXT,
    error_message   TEXT
);
CREATE INDEX sync_runs_root ON sync_runs (root_id, id DESC);
