CREATE TABLE projects (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    financial_impact TEXT NOT NULL
        CHECK (financial_impact IN ('positive', 'neutral', 'negative')),
    is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX projects_single_system_entry
    ON projects (is_system)
    WHERE is_system = 1;

INSERT INTO projects (name, financial_impact, is_system)
VALUES ('No project', 'negative', 1);

CREATE TRIGGER projects_protect_system_entry
BEFORE DELETE ON projects
WHEN OLD.is_system = 1
BEGIN
    SELECT RAISE(ABORT, 'The No project entry cannot be deleted');
END;

CREATE TRIGGER projects_protect_system_entry_update
BEFORE UPDATE ON projects
WHEN OLD.is_system = 1
BEGIN
    SELECT RAISE(ABORT, 'The No project entry cannot be changed');
END;
