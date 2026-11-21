-- Test mode: one row per end-to-end test run started from the dashboard.
CREATE TABLE test_runs (
  id TEXT PRIMARY KEY,
  mock INTEGER NOT NULL,          -- 1 = mock LLM/push, 0 = real integrations
  status TEXT NOT NULL,           -- dispatched | error
  error TEXT,
  created_at TEXT NOT NULL
);

-- Requests the Worker's own sandbox "landlord" received during test runs.
CREATE TABLE sandbox_requests (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  path TEXT NOT NULL,
  body TEXT,
  at TEXT NOT NULL
);
CREATE INDEX sandbox_requests_run ON sandbox_requests (run_id);
