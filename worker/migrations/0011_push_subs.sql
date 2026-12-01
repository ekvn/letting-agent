-- Devices that turned on push in the installed dashboard (web push, src/webpush.ts).
-- endpoint is the push service's address for the device; p256dh and auth are its public keys,
-- used to encrypt each message for it. No personal data: the label is "iPhone", "Mac" and so on.
CREATE TABLE push_subs (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  label TEXT,
  created_at TEXT NOT NULL,
  last_ok_at TEXT,
  last_error TEXT,
  failures INTEGER NOT NULL DEFAULT 0
);
