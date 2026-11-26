const fs = require('fs');
const path = require('path');
const { DB_PATH } = require('./env');

/**
 * Adapter Pattern: Unifies Node.js built-in `node:sqlite` (DatabaseSync)
 * and `sql.js` (WASM fallback for Node < 22.5) behind a single SQL API.
 */
class NodeSqliteAdapter {
  constructor(dbPath) {
    const { DatabaseSync } = require('node:sqlite');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.engineName = 'node:sqlite (native)';
  }

  exec(sql) {
    this.db.exec(sql);
  }

  run(sql, params = []) {
    const stmt = this.db.prepare(sql);
    const result = stmt.run(...params);
    return {
      changes: Number(result.changes || 0),
      lastInsertRowid: Number(result.lastInsertRowid || 0),
    };
  }

  get(sql, params = []) {
    const stmt = this.db.prepare(sql);
    return stmt.get(...params) || null;
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) || [];
  }

  close() {
    this.db.close();
  }
}

class SqlJsAdapter {
  constructor(sqlJsDb, dbPath) {
    this.db = sqlJsDb;
    this.dbPath = dbPath;
    this.engineName = 'sql.js (wasm-fallback)';
  }

  _persist() {
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    const data = this.db.export();
    fs.writeFileSync(this.dbPath, Buffer.from(data));
  }

  exec(sql) {
    this.db.exec(sql);
    this._persist();
  }

  run(sql, params = []) {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      stmt.step();
    } finally {
      stmt.free();
    }
    const changesRow = this.get('SELECT changes() AS c, last_insert_rowid() AS id');
    this._persist();
    return {
      changes: Number(changesRow?.c || 0),
      lastInsertRowid: Number(changesRow?.id || 0),
    };
  }

  get(sql, params = []) {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      if (stmt.step()) {
        return stmt.getAsObject();
      }
      return null;
    } finally {
      stmt.free();
    }
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    const rows = [];
    try {
      stmt.bind(params);
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  close() {
    this._persist();
    this.db.close();
  }
}

/**
 * Singleton Pattern: Manages a single shared SQLite database connection
 * and schema lifecycle across the entire application.
 */
class DatabaseManager {
  constructor() {
    if (DatabaseManager._instance) {
      return DatabaseManager._instance;
    }
    this.adapter = null;
    this.initialized = false;
    DatabaseManager._instance = this;
  }

  static getInstance() {
    if (!DatabaseManager._instance) {
      DatabaseManager._instance = new DatabaseManager();
    }
    return DatabaseManager._instance;
  }

  async init(customPath = DB_PATH) {
    if (this.initialized && this.adapter) {
      return this;
    }

    try {
      this.adapter = new NodeSqliteAdapter(customPath);
    } catch (_err) {
      const initSqlJs = require('sql.js');
      const SQL = await initSqlJs({
        locateFile: (file) => require.resolve(`sql.js/dist/${file}`),
      });
      const buffer = fs.existsSync(customPath) ? fs.readFileSync(customPath) : null;
      const sqlJsDb = buffer ? new SQL.Database(buffer) : new SQL.Database();
      this.adapter = new SqlJsAdapter(sqlJsDb, customPath);
    }

    this._initSchema();
    this.initialized = true;
    return this;
  }

  _initSchema() {
    this.adapter.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS revoked_sessions (
        jti TEXT PRIMARY KEY,
        revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        first_name TEXT NOT NULL,
        last_name TEXT NOT NULL,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        bio TEXT DEFAULT '',
        work TEXT DEFAULT '',
        education TEXT DEFAULT '',
        location TEXT DEFAULT '',
        relationship_status TEXT DEFAULT '',
        dob TEXT DEFAULT '',
        gender TEXT DEFAULT '',
        avatar_url TEXT NOT NULL DEFAULT '/assets/avatar-default.svg',
        cover_url TEXT NOT NULL DEFAULT '/assets/cover-campus.svg',
        is_demo INTEGER NOT NULL DEFAULT 0,
        is_verified INTEGER NOT NULL DEFAULT 0,
        last_seen TEXT NOT NULL DEFAULT (datetime('now')),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        feeling TEXT DEFAULT '',
        background_style TEXT DEFAULT '',
        privacy TEXT NOT NULL DEFAULT 'public',
        media_url TEXT DEFAULT '',
        media_type TEXT NOT NULL DEFAULT 'none',
        media_mime TEXT DEFAULT '',
        shared_post_id INTEGER DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (shared_post_id) REFERENCES posts(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS post_reactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        reaction_type TEXT NOT NULL DEFAULT 'like',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(post_id, user_id),
        FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        parent_comment_id INTEGER DEFAULT NULL,
        content TEXT NOT NULL DEFAULT '',
        media_url TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (parent_comment_id) REFERENCES comments(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS comment_likes (
        comment_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (comment_id, user_id),
        FOREIGN KEY (comment_id) REFERENCES comments(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS saved_posts (
        user_id INTEGER NOT NULL,
        post_id INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, post_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS stories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        caption TEXT DEFAULT '',
        bg_color TEXT DEFAULT '',
        media_url TEXT DEFAULT '',
        media_type TEXT NOT NULL DEFAULT 'text',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT NOT NULL DEFAULT (datetime('now', '+24 hours')),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS story_views (
        story_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        viewed_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (story_id, user_id),
        FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS friendships (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        requester_id INTEGER NOT NULL,
        addressee_id INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(requester_id, addressee_id),
        FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (addressee_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender_id INTEGER NOT NULL,
        receiver_id INTEGER NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        msg_type TEXT NOT NULL DEFAULT 'text',
        media_url TEXT DEFAULT '',
        reaction TEXT DEFAULT '',
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS call_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        caller_id INTEGER NOT NULL,
        callee_id INTEGER NOT NULL,
        call_type TEXT NOT NULL DEFAULT 'voice',
        status TEXT NOT NULL DEFAULT 'ringing',
        duration_seconds INTEGER NOT NULL DEFAULT 0,
        started_at TEXT NOT NULL DEFAULT (datetime('now')),
        ended_at TEXT DEFAULT NULL,
        FOREIGN KEY (caller_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (callee_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        actor_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        entity_id INTEGER DEFAULT NULL,
        text TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_posts_media ON posts(media_type, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_reactions_post ON post_reactions(post_id);
      CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages(sender_id, receiver_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_friendships_pair ON friendships(requester_id, addressee_id, status);
    `);
  }

  getEngineName() {
    return this.adapter?.engineName || 'uninitialized';
  }

  run(sql, params = []) {
    return this.adapter.run(sql, params);
  }

  get(sql, params = []) {
    return this.adapter.get(sql, params);
  }

  all(sql, params = []) {
    return this.adapter.all(sql, params);
  }

  exec(sql) {
    return this.adapter.exec(sql);
  }

  close() {
    if (this.adapter) {
      this.adapter.close();
      this.adapter = null;
      this.initialized = false;
    }
  }
}

module.exports = DatabaseManager;
