// Session store backed by the existing better-sqlite3 database connection.
// Implements the interface required by express-session:
//   Required:    get, set, destroy
//   Recommended: touch (so we can keep resave: false)

// WARNING: Written by Anthropic's Claude

const { Store } = require("express-session");

// Default session TTL if the cookie carries no expiry
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

class SqliteSessionStore extends Store {
  constructor(db) {
    super();

    this.db = db;

    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        sid        TEXT PRIMARY KEY,
        data       TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);

    // Periodically delete expired sessions so the table doesn't grow forever
    setInterval(() => {
      db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
    }, 15 * 60 * 1000).unref(); // unref() so this timer doesn't prevent clean shutdown
  }

  // Returns expiry timestamp in ms, derived from the session cookie if present
  _expires(session) {
    return session?.cookie?.expires
      ? new Date(session.cookie.expires).getTime()
      : Date.now() + DEFAULT_TTL_MS;
  }

  get(sid, cb) {
    try {
      const row = this.db
        .prepare("SELECT data, expires_at FROM sessions WHERE sid = ?")
        .get(sid);
      if (!row || row.expires_at <= Date.now()) return cb(null, null);
      cb(null, JSON.parse(row.data));
    } catch (err) {
      cb(err);
    }
  }

  set(sid, session, cb) {
    try {
      this.db.prepare(`
        INSERT INTO sessions (sid, data, expires_at) VALUES (?, ?, ?)
        ON CONFLICT(sid) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at
      `).run(sid, JSON.stringify(session), this._expires(session));
      cb(null);
    } catch (err) {
      cb(err);
    }
  }

  destroy(sid, cb) {
    try {
      this.db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
      cb(null);
    } catch (err) {
      cb(err);
    }
  }

  // Updates expiry without rewriting session data — keeps resave: false correct
  touch(sid, session, cb) {
    try {
      this.db
        .prepare("UPDATE sessions SET expires_at = ? WHERE sid = ?")
        .run(this._expires(session), sid);
      cb(null);
    } catch (err) {
      cb(err);
    }
  }
}

module.exports = SqliteSessionStore;
