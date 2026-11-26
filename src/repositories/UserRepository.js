const crypto = require('crypto');
const { SESSION_TTL_MS } = require('../config/env');

const TOKEN_SECRET = process.env.SESSION_SECRET || 'cse444-facebook-clone-hmac-secret-v1';

class UserRepository {
  constructor(db) {
    this.db = db;
  }

  static signPayload(payloadObj) {
    const encoded = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
    const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
    return `fbc.${encoded}.${sig}`;
  }

  static verifySignedToken(token) {
    if (!token || typeof token !== 'string' || !token.startsWith('fbc.')) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [, encoded, sig] = parts;
    const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (!payload || !payload.exp || Number(payload.exp) < Date.now()) return null;
      return payload;
    } catch (_) {
      return null;
    }
  }

  static hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
    return `${salt}:${derived}`;
  }

  static verifyPassword(password, storedHash) {
    if (!storedHash || !storedHash.includes(':')) return false;
    const [salt, keyHex] = storedHash.split(':');
    const derived = crypto.scryptSync(String(password), salt, 64);
    const storedBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  }

  toPublicUser(row) {
    if (!row) return null;
    const { password_hash: _ph, ...safe } = row;
    return {
      ...safe,
      id: Number(safe.id),
      is_demo: Boolean(safe.is_demo),
      is_verified: Boolean(safe.is_verified),
    };
  }

  countAll() {
    const row = this.db.get('SELECT COUNT(*) AS count FROM users');
    return Number(row?.count || 0);
  }

  findById(id) {
    const row = this.db.get('SELECT * FROM users WHERE id = ?', [Number(id)]);
    return this.toPublicUser(row);
  }

  findByEmailWithHash(email) {
    return this.db.get('SELECT * FROM users WHERE LOWER(email) = LOWER(?)', [String(email).trim()]);
  }

  findDemoAccounts() {
    const rows = this.db.all(
      'SELECT * FROM users WHERE is_demo = 1 ORDER BY id ASC LIMIT 4'
    );
    return rows.map((r) => this.toPublicUser(r));
  }

  listAll() {
    const rows = this.db.all('SELECT * FROM users ORDER BY id ASC');
    return rows.map((r) => this.toPublicUser(r));
  }

  searchUsers(query, limit = 15) {
    const like = `%${String(query || '').trim()}%`;
    const rows = this.db.all(
      `SELECT * FROM users
       WHERE full_name LIKE ? OR email LIKE ? OR bio LIKE ? OR education LIKE ?
       ORDER BY is_demo DESC, full_name ASC
       LIMIT ?`,
      [like, like, like, like, Number(limit)]
    );
    return rows.map((r) => this.toPublicUser(r));
  }

  create({
    firstName,
    lastName,
    email,
    password,
    passwordHashOverride = null,
    bio = '',
    work = '',
    education = '',
    location = '',
    relationshipStatus = '',
    dob = '',
    gender = '',
    avatarUrl = '/assets/avatar-default.svg',
    coverUrl = '/assets/cover-campus.svg',
    isDemo = 0,
    isVerified = 0,
  }) {
    const fn = String(firstName || '').trim();
    const ln = String(lastName || '').trim();
    const fullName = `${fn} ${ln}`.trim();
    const passwordHash = passwordHashOverride || UserRepository.hashPassword(password);

    const res = this.db.run(
      `INSERT INTO users
       (first_name, last_name, full_name, email, password_hash, bio, work, education, location,
        relationship_status, dob, gender, avatar_url, cover_url, is_demo, is_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        fn,
        ln,
        fullName,
        String(email).trim().toLowerCase(),
        passwordHash,
        bio,
        work,
        education,
        location,
        relationshipStatus,
        dob,
        gender,
        avatarUrl,
        coverUrl,
        isDemo ? 1 : 0,
        isVerified ? 1 : 0,
      ]
    );
    return this.findById(res.lastInsertRowid);
  }

  updateProfile(userId, fields) {
    const current = this.findById(userId);
    if (!current) return null;

    const firstName = fields.first_name !== undefined ? String(fields.first_name).trim() : current.first_name;
    const lastName = fields.last_name !== undefined ? String(fields.last_name).trim() : current.last_name;
    const fullName = `${firstName} ${lastName}`.trim() || current.full_name;
    const bio = fields.bio !== undefined ? String(fields.bio).slice(0, 300) : current.bio;
    const work = fields.work !== undefined ? String(fields.work).slice(0, 140) : current.work;
    const education = fields.education !== undefined ? String(fields.education).slice(0, 140) : current.education;
    const location = fields.location !== undefined ? String(fields.location).slice(0, 140) : current.location;
    const relationshipStatus =
      fields.relationship_status !== undefined
        ? String(fields.relationship_status).slice(0, 60)
        : current.relationship_status;

    this.db.run(
      `UPDATE users
       SET first_name = ?, last_name = ?, full_name = ?, bio = ?, work = ?, education = ?,
           location = ?, relationship_status = ?
       WHERE id = ?`,
      [firstName, lastName, fullName, bio, work, education, location, relationshipStatus, Number(userId)]
    );
    return this.findById(userId);
  }

  updateAvatar(userId, avatarUrl) {
    this.db.run('UPDATE users SET avatar_url = ? WHERE id = ?', [avatarUrl, Number(userId)]);
    return this.findById(userId);
  }

  updateCover(userId, coverUrl) {
    this.db.run('UPDATE users SET cover_url = ? WHERE id = ?', [coverUrl, Number(userId)]);
    return this.findById(userId);
  }

  touchLastSeen(userId) {
    this.db.run(`UPDATE users SET last_seen = datetime('now') WHERE id = ?`, [Number(userId)]);
  }

  createSession(userId) {
    const user = this.findById(userId);
    const expMs = Date.now() + SESSION_TTL_MS;
    const expiresAt = new Date(expMs).toISOString();
    const jti = crypto.randomBytes(12).toString('hex');
    const token = UserRepository.signPayload({
      uid: Number(userId),
      email: user?.email || '',
      fn: user?.first_name || '',
      ln: user?.last_name || '',
      exp: expMs,
      jti,
    });
    this.db.run(
      'INSERT OR REPLACE INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)',
      [token, Number(userId), expiresAt]
    );
    return { token, expiresAt };
  }

  findUserBySessionToken(token) {
    if (!token) return null;
    const tokStr = String(token);

    // 1. Check signed token validity & revocation first
    const payload = UserRepository.verifySignedToken(tokStr);
    if (payload?.jti) {
      const revoked = this.db.get('SELECT jti FROM revoked_sessions WHERE jti = ?', [payload.jti]);
      if (revoked) return null;
    }

    // 2. Check local SQLite sessions table
    const row = this.db.get(
      `SELECT u.*, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`,
      [tokStr]
    );
    if (row) {
      if (new Date(row.expires_at).getTime() < Date.now()) {
        this.deleteSession(tokStr);
        return null;
      }
      const { expires_at: _exp, ...userRow } = row;
      return this.toPublicUser(userRow);
    }

    // 3. Stateless multi-instance fallback (Vercel serverless across warm/cold containers)
    if (!payload) return null;

    let user = null;
    if (payload.email) {
      const byEmail = this.findByEmailWithHash(payload.email);
      if (byEmail) user = this.toPublicUser(byEmail);
    }
    if (!user && payload.uid) {
      user = this.findById(payload.uid);
    }
    // If a newly signed-up user hits a fresh serverless instance, transparently restore their account row
    if (!user && payload.email && payload.fn) {
      user = this.create({
        firstName: payload.fn,
        lastName: payload.ln || '',
        email: payload.email,
        passwordHashOverride: 'stateless:rehydrated',
        bio: 'New to FaceConnect!',
        avatarUrl: '/assets/avatar-default.svg',
        coverUrl: '/assets/cover-tech.svg',
      });
    }
    if (user) {
      this.db.run(
        'INSERT OR IGNORE INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)',
        [tokStr, Number(user.id), new Date(payload.exp).toISOString()]
      );
    }
    return user;
  }

  deleteSession(token) {
    if (!token) return;
    const tokStr = String(token);
    this.db.run('DELETE FROM sessions WHERE token = ?', [tokStr]);
    const payload = UserRepository.verifySignedToken(tokStr);
    if (payload?.jti) {
      this.db.run('INSERT OR IGNORE INTO revoked_sessions (jti) VALUES (?)', [payload.jti]);
    }
  }
}

module.exports = UserRepository;
