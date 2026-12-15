-- Jukboxx API database (Cloudflare D1)
-- Run once:  npx wrangler d1 execute jukboxx --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS likes (
  item_id    TEXT    NOT NULL,
  voter      TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, voter)
);

CREATE TABLE IF NOT EXISTS songs (
  id          TEXT PRIMARY KEY,
  youtube_id  TEXT    NOT NULL,
  name        TEXT    NOT NULL,
  nickname    TEXT    NOT NULL,
  comments    TEXT    NOT NULL DEFAULT '[]',  -- JSON array of strings
  start_s     INTEGER NOT NULL DEFAULT 0,
  end_s       INTEGER NOT NULL DEFAULT 0,
  status      TEXT    NOT NULL DEFAULT 'live', -- live | pending | hidden
  ip_hash     TEXT,
  created_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS songs_status ON songs (status, created_at);
CREATE INDEX IF NOT EXISTS songs_ip     ON songs (ip_hash, created_at);
