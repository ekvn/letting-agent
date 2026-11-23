-- The listings open on each followed website, as the cron last read them. Written only when
-- they change, so the map reads them from here instead of fetching the landlords' pages again.
CREATE TABLE active_snapshot (
  source TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  listings TEXT NOT NULL,   -- JSON array of map listings (open ones only)
  at TEXT NOT NULL          -- when they last changed
);
