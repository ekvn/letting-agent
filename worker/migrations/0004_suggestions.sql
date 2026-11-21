-- "Add a site" jobs: the dashboard creates one, GitHub Actions (agent/suggest.py) fills in the result.
CREATE TABLE suggestions (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  status TEXT NOT NULL,          -- pending | done | error
  result TEXT,                   -- JSON: proposed source + test result + notes
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
