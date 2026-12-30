CREATE TABLE IF NOT EXISTS scan_events (
  event_id     TEXT PRIMARY KEY,
  observed_at  TEXT NOT NULL,
  decision     TEXT NOT NULL CHECK (decision IN ('pending_review', 'approved', 'rejected')),
  source_label TEXT,
  payload      BLOB NOT NULL, -- SQLite jsonb(?) binary JSON
  qr_data      BLOB NOT NULL  -- SQLite jsonb(?) for your qr.data/v1 frame
);

CREATE INDEX IF NOT EXISTS idx_scan_events_decision
  ON scan_events (decision, observed_at DESC);