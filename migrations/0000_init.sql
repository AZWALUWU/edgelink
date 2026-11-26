PRAGMA foreign_keys = ON;
CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, salt TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch()));
CREATE TABLE links (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, slug TEXT NOT NULL UNIQUE, destination_url TEXT NOT NULL, expires_at INTEGER, enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)), created_at INTEGER NOT NULL DEFAULT (unixepoch()));
CREATE INDEX idx_links_user ON links(user_id, created_at DESC);
CREATE TABLE click_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, link_id TEXT NOT NULL REFERENCES links(id) ON DELETE CASCADE, clicked_at INTEGER NOT NULL DEFAULT (unixepoch()), country TEXT, device TEXT NOT NULL CHECK(device IN ('mobile','desktop','tablet','unknown')), referrer TEXT);
CREATE INDEX idx_clicks_link_time ON click_logs(link_id, clicked_at);
