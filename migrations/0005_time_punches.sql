CREATE TABLE time_punches (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects (id) ON DELETE RESTRICT,
    activity_id INTEGER NOT NULL REFERENCES activities (id) ON DELETE RESTRICT,
    person_id INTEGER NOT NULL REFERENCES persons (id) ON DELETE RESTRICT,
    punch_date TEXT NOT NULL CHECK (
        length(punch_date) = 10 AND
        punch_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND
        date(punch_date, '+0 days') = punch_date
    ),
    start_time TEXT NOT NULL CHECK (
        length(start_time) = 5 AND
        start_time GLOB '[0-2][0-9]:[0-5][0-9]' AND
        start_time < '24:00'
    ),
    end_time TEXT NOT NULL CHECK (
        length(end_time) = 5 AND
        end_time GLOB '[0-2][0-9]:[0-5][0-9]' AND
        end_time < '24:00'
    ),
    description TEXT CHECK (description IS NULL OR length(description) <= 2000),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (start_time < end_time)
);

CREATE INDEX time_punches_timeline
    ON time_punches (punch_date DESC, start_time DESC);

CREATE INDEX time_punches_project_id ON time_punches (project_id);
CREATE INDEX time_punches_activity_id ON time_punches (activity_id);
CREATE INDEX time_punches_person_id ON time_punches (person_id);
