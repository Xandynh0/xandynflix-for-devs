-- v4 (Etapa 6): progresso das aulas, tempo de estudo e gamificação. Só dados locais do usuário.
--
-- Unidades e convenções:
--   * tempo assistido em milissegundos REAIS de relógio com o vídeo tocando (não tempo de vídeo);
--   * instantes em milissegundos desde a época (UTC) — `*_at_ms`;
--   * dia lógico = data local com virada às 04:00 (texto AAAA-MM-DD), calculado no backend;
--   * posições/durações de vídeo em segundos (REAL).
-- O XP por minuto assistido NÃO é registrado linha a linha: é derivado do tempo total
-- (1 XP por minuto inteiro). O XP de eventos (meta, aula, módulo, curso) fica em `xp_events`,
-- com chave única — reprocessar o mesmo evento nunca paga duas vezes.

-- Uma sessão por abertura de aula no player. Os pulsos trazem uma sequência crescente:
-- pulso repetido ou fora de ordem é ignorado (idempotência), e o tempo só é creditado entre
-- dois pulsos consecutivos aceitos da mesma sessão.
CREATE TABLE watch_sessions (
    id                TEXT    PRIMARY KEY CHECK (length(id) BETWEEN 8 AND 64),
    root_id           INTEGER NOT NULL REFERENCES library_roots (id),
    course_drive_id   TEXT    NOT NULL,
    lesson_drive_id   TEXT    NOT NULL,
    started_at_ms     INTEGER NOT NULL,
    last_seq          INTEGER NOT NULL CHECK (last_seq >= 0),
    last_at_ms        INTEGER NOT NULL,
    last_playing      INTEGER NOT NULL CHECK (last_playing IN (0, 1)),
    last_position_s   REAL,
    credited_ms       INTEGER NOT NULL DEFAULT 0 CHECK (credited_ms >= 0)
) WITHOUT ROWID;
CREATE INDEX watch_sessions_age ON watch_sessions (last_at_ms);

-- Progresso por aula (por raiz: trocar de biblioteca não mistura progresso).
CREATE TABLE lesson_progress (
    root_id             INTEGER NOT NULL REFERENCES library_roots (id),
    lesson_drive_id     TEXT    NOT NULL,
    course_drive_id     TEXT    NOT NULL,
    duration_s          REAL             CHECK (duration_s IS NULL OR duration_s > 0),
    position_s          REAL    NOT NULL DEFAULT 0 CHECK (position_s >= 0),
    -- trechos do vídeo efetivamente tocados, mesclados e ordenados: [[início, fim], ...]
    intervals           TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(intervals)),
    covered_s           REAL    NOT NULL DEFAULT 0 CHECK (covered_s >= 0),
    watched_ms          INTEGER NOT NULL DEFAULT 0 CHECK (watched_ms >= 0),
    completed_at_ms     INTEGER,
    last_watched_at_ms  INTEGER NOT NULL,
    PRIMARY KEY (root_id, lesson_drive_id)
) WITHOUT ROWID;
CREATE INDEX lesson_progress_course ON lesson_progress (root_id, course_drive_id);
CREATE INDEX lesson_progress_recent ON lesson_progress (root_id, last_watched_at_ms DESC);

-- Tempo de estudo por dia lógico (todas as bibliotecas somadas: é tempo do usuário).
CREATE TABLE daily_activity (
    day             TEXT    PRIMARY KEY CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    watched_ms      INTEGER NOT NULL DEFAULT 0 CHECK (watched_ms >= 0),
    goal_met_at_ms  INTEGER
) WITHOUT ROWID;

-- XP de eventos. A chave identifica o evento: 'goal:<dia>', 'lesson:<raiz>:<aula>',
-- 'module:<raiz>:<módulo>', 'course:<raiz>:<curso>'.
CREATE TABLE xp_events (
    key     TEXT    PRIMARY KEY,
    kind    TEXT    NOT NULL CHECK (kind IN ('daily_goal', 'lesson', 'module', 'course')),
    amount  INTEGER NOT NULL CHECK (amount > 0),
    day     TEXT    NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    at_ms   INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX xp_events_day ON xp_events (day);

-- Conquistas desbloqueadas (uma vez cada).
CREATE TABLE achievements (
    id      TEXT    PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 80),
    day     TEXT    NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    at_ms   INTEGER NOT NULL
) WITHOUT ROWID;
