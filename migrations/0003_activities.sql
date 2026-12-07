CREATE TABLE activities (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    hourly_rate_cents INTEGER NOT NULL CHECK (hourly_rate_cents >= 0),
    is_lost_time INTEGER NOT NULL DEFAULT 0 CHECK (is_lost_time IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX activities_single_lost_time_entry
    ON activities (is_lost_time)
    WHERE is_lost_time = 1;

INSERT INTO activities (name, hourly_rate_cents, is_lost_time)
VALUES ('Lost time', 0, 1);

CREATE TRIGGER activities_protect_lost_time_entry
BEFORE DELETE ON activities
WHEN OLD.is_lost_time = 1
BEGIN
    SELECT RAISE(ABORT, 'The Lost time activity cannot be deleted');
END;

CREATE TRIGGER activities_protect_lost_time_flag
BEFORE UPDATE ON activities
WHEN OLD.is_lost_time = 1 AND NEW.is_lost_time != 1
BEGIN
    SELECT RAISE(ABORT, 'The Lost time activity flag cannot be removed');
END;

DROP TRIGGER projects_protect_system_entry_update;

CREATE TRIGGER projects_protect_system_entry_update
BEFORE UPDATE ON projects
WHEN OLD.is_system = 1 AND (
    NEW.id != OLD.id OR
    hex(NEW.name) != hex(OLD.name) OR
    NEW.is_system != OLD.is_system OR
    NEW.created_at != OLD.created_at
)
BEGIN
    SELECT RAISE(ABORT, 'Only the No project financial impact can be changed');
END;
