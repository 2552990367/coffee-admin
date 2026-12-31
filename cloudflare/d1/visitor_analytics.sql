CREATE TABLE IF NOT EXISTS coffee_visitor_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL UNIQUE,
  ip_address TEXT,
  country TEXT,
  region TEXT,
  city TEXT,
  started_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  visit_number INTEGER NOT NULL,
  page_path TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_coffee_visits_visitor_started
  ON coffee_visitor_sessions(visitor_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_coffee_visits_started
  ON coffee_visitor_sessions(started_at DESC);

-- One row per page load. A visitor session can therefore contain the complete
-- ordered navigation trail instead of only the last page that was viewed.
CREATE TABLE IF NOT EXISTS coffee_visitor_page_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_view_id TEXT NOT NULL UNIQUE,
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  ip_address TEXT,
  country TEXT,
  region TEXT,
  city TEXT,
  page_path TEXT NOT NULL,
  referrer TEXT,
  entered_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  exited_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_coffee_page_views_visitor_entered
  ON coffee_visitor_page_views(visitor_id, entered_at DESC);
CREATE INDEX IF NOT EXISTS idx_coffee_page_views_session_entered
  ON coffee_visitor_page_views(session_id, entered_at ASC);
CREATE INDEX IF NOT EXISTS idx_coffee_page_views_path_entered
  ON coffee_visitor_page_views(page_path, entered_at DESC);
