-- Star and hide listings in the dashboard (swipe right / left on a phone).
ALTER TABLE listings ADD COLUMN starred INTEGER NOT NULL DEFAULT 0;
ALTER TABLE listings ADD COLUMN dismissed INTEGER NOT NULL DEFAULT 0;

-- Place lookups for the map (OpenStreetMap Nominatim), cached so each address is looked up once.
-- lat/lon NULL = not found.
CREATE TABLE geocode (
  q TEXT PRIMARY KEY,
  lat REAL,
  lon REAL,
  at TEXT NOT NULL
);
