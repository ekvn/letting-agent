-- Booked viewing time (UTC ISO) for flows that book one, e.g. Kereby.
-- claim refuses a second live submission with the same time, so viewings never clash.
ALTER TABLE submissions ADD COLUMN viewing_at TEXT;
CREATE INDEX submissions_viewing ON submissions (viewing_at, status);
