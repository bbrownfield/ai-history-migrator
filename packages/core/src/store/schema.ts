/** Embedded so the schema ships with the compiled output with no copy step. */
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS conversations (
  archive_id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  original_id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  pinned INTEGER,
  pinned_by_user INTEGER NOT NULL DEFAULT 0,
  project TEXT,
  content_hash TEXT NOT NULL,
  char_count INTEGER NOT NULL,
  message_count INTEGER NOT NULL,
  UNIQUE (source, original_id)
);

CREATE TABLE IF NOT EXISTS messages (
  archive_id TEXT NOT NULL REFERENCES conversations(archive_id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  role TEXT NOT NULL,
  text TEXT NOT NULL,
  time TEXT,
  model TEXT,
  branch TEXT NOT NULL,
  attachments_json TEXT NOT NULL,
  PRIMARY KEY (archive_id, branch, ord)
);

CREATE TABLE IF NOT EXISTS profile (
  source TEXT NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  UNIQUE (source, kind, text)
);

CREATE TABLE IF NOT EXISTS imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  export_path TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  added INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  unchanged INTEGER NOT NULL,
  stale INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL
);
`;
