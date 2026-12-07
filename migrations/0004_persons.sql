CREATE TABLE persons (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    is_self INTEGER NOT NULL DEFAULT 0 CHECK (is_self IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX persons_single_self_entry
    ON persons (is_self)
    WHERE is_self = 1;

INSERT INTO persons (name, is_self)
VALUES ('Me', 1);

CREATE TRIGGER persons_protect_self_entry
BEFORE DELETE ON persons
WHEN OLD.is_self = 1
BEGIN
    SELECT RAISE(ABORT, 'Your person entry cannot be deleted');
END;

CREATE TRIGGER persons_protect_self_flag
BEFORE UPDATE ON persons
WHEN OLD.is_self = 1 AND NEW.is_self != 1
BEGIN
    SELECT RAISE(ABORT, 'The self person flag cannot be removed');
END;
