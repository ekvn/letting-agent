-- Settings edited from the dashboard: profile, message, sources. JSON values.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,          -- profile | message | sources
  value TEXT NOT NULL,           -- JSON
  version INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

-- Every saved version, for the change log and rollback.
CREATE TABLE settings_history (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
CREATE INDEX settings_history_key ON settings_history (key, version);

-- When the landlord status was last set by hand (for the "afslag pr. uge" chart).
ALTER TABLE listings ADD COLUMN landlord_status_at TEXT;
