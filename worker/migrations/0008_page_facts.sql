-- Prices the map read from a listing's own page (for listings the agent never looked at).
-- Read once per listing; a failed read is retried after a week. Display only.
CREATE TABLE page_facts (
  source TEXT NOT NULL,
  id TEXT NOT NULL,
  rent REAL,
  utilities REAL,
  ok INTEGER NOT NULL,          -- 1 = the page was read, 0 = it could not be read
  at TEXT NOT NULL,
  PRIMARY KEY (source, id)
);
