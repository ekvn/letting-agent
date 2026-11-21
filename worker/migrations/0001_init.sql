-- One row per listing the agent has looked at, with its latest outcome.
CREATE TABLE listings (
  source TEXT NOT NULL,
  id TEXT NOT NULL,
  url TEXT,
  title TEXT,
  address TEXT,
  zip TEXT,
  city TEXT,
  rent REAL,
  total_rent REAL,
  m2 REAL,
  rooms REAL,
  detected_at TEXT,
  outcome TEXT,            -- latest event kind, see events.kind
  score INTEGER,
  reason TEXT,
  submitted_at TEXT,
  landlord_status TEXT,    -- set by hand later: viewing | rejected | offer | declined
  updated_at TEXT NOT NULL,
  PRIMARY KEY (source, id)
);

-- Append-only log of every decision, for timing and the dashboard.
CREATE TABLE events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  source TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  kind TEXT NOT NULL,      -- filtered | low_score | match | error | dry_run | submitted | submit_failed | captcha | skipped
  data TEXT                -- JSON
);
CREATE INDEX events_listing ON events (source, listing_id);
CREATE INDEX events_at ON events (at);

-- Real submissions only. The primary key is the dedup guarantee.
CREATE TABLE submissions (
  source TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  claimed_at TEXT NOT NULL,
  day TEXT NOT NULL,       -- Europe/Copenhagen date, for the daily limit
  status TEXT NOT NULL,    -- claimed | sent | failed
  detail TEXT,
  finished_at TEXT,
  PRIMARY KEY (source, listing_id)
);
CREATE INDEX submissions_day ON submissions (day, status);
