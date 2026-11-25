-- v3: catálogo classificado (árvore lógica), correções manuais e estado/histórico da
-- classificação. Não altera nenhuma tabela anterior (drive_items continua espelho fiel).
-- Dados deriváveis não são armazenados: confiança numérica (vem da faixa), curso de cada nó
-- (vem da árvore), chave de ordenação (vem do título), órfãs (calculadas a cada execução).

CREATE TABLE catalog_nodes (
    root_id          INTEGER NOT NULL,
    drive_id         TEXT    NOT NULL,
    role             TEXT    NOT NULL CHECK (role IN ('root','collection','course','module','lesson','material_group','material','ignored','unknown')),
    parent_drive_id  TEXT,                -- pai LÓGICO (pode diferir do pai físico)
    title            TEXT    NOT NULL,    -- título limpo (NFC); o nome original fica em drive_items
    number_path      TEXT,                -- ex.: "2.10" (saída do classificador)
    position         INTEGER NOT NULL CHECK (position >= 1),
    declared_hours   REAL,
    tags             TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),
    material_kind    TEXT,
    attached_to      TEXT,
    hidden           INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
    band             TEXT    NOT NULL CHECK (band IN ('high','medium','low')),
    reasons          TEXT    NOT NULL CHECK (json_valid(reasons)),
    review           TEXT    NOT NULL CHECK (review IN ('auto','pending','overridden')),
    PRIMARY KEY (root_id, drive_id),
    FOREIGN KEY (root_id, drive_id) REFERENCES drive_items (root_id, drive_id)
) WITHOUT ROWID;
CREATE INDEX catalog_nodes_children ON catalog_nodes (root_id, parent_drive_id, position);
CREATE INDEX catalog_nodes_role ON catalog_nodes (root_id, role);
CREATE INDEX catalog_nodes_pending ON catalog_nodes (root_id) WHERE review = 'pending';

-- Correções manuais. Sem chave estrangeira para drive_items de propósito: a correção sobrevive
-- ao desaparecimento do item e volta a valer quando ele reaparece. Nunca apagadas automaticamente.
CREATE TABLE catalog_overrides (
    root_id     INTEGER NOT NULL REFERENCES library_roots (id),
    drive_id    TEXT    NOT NULL,
    field       TEXT    NOT NULL CHECK (field IN ('role','parent','title','hidden','position')),
    value       TEXT    NOT NULL CHECK (json_valid(value)),
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (root_id, drive_id, field)
) WITHOUT ROWID;

-- Estado da última classificação CONFIRMADA por raiz (só muda junto com o catálogo).
CREATE TABLE classification_state (
    root_id                 INTEGER PRIMARY KEY REFERENCES library_roots (id),
    rules_version           INTEGER NOT NULL,
    classified_sync_run_id  INTEGER REFERENCES sync_runs (id),
    overrides_fingerprint   TEXT    NOT NULL,
    classified_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE classification_runs (
    id                  INTEGER PRIMARY KEY,
    root_id             INTEGER NOT NULL REFERENCES library_roots (id),
    trigger             TEXT    NOT NULL CHECK (trigger IN ('after_sync','startup','manual')),
    sync_run_id         INTEGER REFERENCES sync_runs (id),
    rules_version       INTEGER NOT NULL,
    status              TEXT    NOT NULL CHECK (status IN ('running','success','failed','interrupted')),
    started_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    finished_at         TEXT,
    duration_ms         INTEGER,
    items               INTEGER,
    courses             INTEGER,
    modules             INTEGER,
    lessons             INTEGER,
    materials           INTEGER,
    material_groups     INTEGER,
    collections         INTEGER,
    ignored             INTEGER,
    unknown             INTEGER,
    pending             INTEGER,
    inserted            INTEGER,
    updated             INTEGER,
    deleted             INTEGER,
    overrides_applied   INTEGER,
    overrides_orphaned  INTEGER,
    overrides_rejected  INTEGER,
    error_code          TEXT,
    error_message       TEXT
);
CREATE INDEX classification_runs_root ON classification_runs (root_id, id DESC);
