-- Every listing the agent has seen on the followed websites, for the price check: is this
-- listing cheap or expensive per m² for its area? One row per listing, written the first time
-- it is seen (rent filled in later when only the listing page has it). Never shown on its own.
CREATE TABLE price_obs (
  source TEXT NOT NULL,
  id TEXT NOT NULL,
  zip TEXT NOT NULL,
  m2 REAL NOT NULL,
  rooms REAL,
  rent REAL,                -- monthly rent without aconto; NULL until known
  first_seen TEXT NOT NULL,
  PRIMARY KEY (source, id)
);
CREATE INDEX price_obs_zip ON price_obs (zip);

-- Start from what the cron already saved: the open listings and the listing pages it has read.
INSERT OR IGNORE INTO price_obs (source, id, zip, m2, rooms, rent, first_seen)
SELECT s.source, json_extract(j.value, '$.id'), json_extract(j.value, '$.zip'), json_extract(j.value, '$.m2'),
       json_extract(j.value, '$.rooms'), COALESCE(json_extract(j.value, '$.rent'), p.rent), s.at
FROM active_snapshot s, json_each(s.listings) j
LEFT JOIN page_facts p ON p.source = s.source AND p.id = json_extract(j.value, '$.id')
WHERE json_extract(j.value, '$.zip') IS NOT NULL AND json_extract(j.value, '$.m2') > 0;
