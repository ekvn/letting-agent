-- Listing cards in the dashboard: the first photo and the move-in date from the list page.
ALTER TABLE listings ADD COLUMN image TEXT;
ALTER TABLE listings ADD COLUMN available_from TEXT;

-- "Last checked": one row per cron trigger, updated by every scheduled run.
CREATE TABLE heartbeat (
  cron TEXT PRIMARY KEY,
  at TEXT NOT NULL
);
