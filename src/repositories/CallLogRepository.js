class CallLogRepository {
  constructor(db) {
    this.db = db;
  }

  create({ callerId, calleeId, callType = 'voice', status = 'ringing' }) {
    const res = this.db.run(
      `INSERT INTO call_logs (caller_id, callee_id, call_type, status)
       VALUES (?, ?, ?, ?)`,
      [Number(callerId), Number(calleeId), String(callType), String(status)]
    );
    return this.findById(res.lastInsertRowid);
  }

  findById(id) {
    const row = this.db.get(
      `SELECT cl.*, c1.full_name AS caller_name, c1.avatar_url AS caller_avatar,
              c2.full_name AS callee_name, c2.avatar_url AS callee_avatar
       FROM call_logs cl
       JOIN users c1 ON c1.id = cl.caller_id
       JOIN users c2 ON c2.id = cl.callee_id
       WHERE cl.id = ?`,
      [Number(id)]
    );
    if (!row) return null;
    return {
      ...row,
      id: Number(row.id),
      caller_id: Number(row.caller_id),
      callee_id: Number(row.callee_id),
      duration_seconds: Number(row.duration_seconds || 0),
    };
  }

  finish(id, { status = 'ended', durationSeconds = 0 }) {
    this.db.run(
      `UPDATE call_logs
       SET status = ?, duration_seconds = ?, ended_at = datetime('now')
       WHERE id = ?`,
      [String(status), Math.max(0, Number(durationSeconds || 0)), Number(id)]
    );
    return this.findById(id);
  }

  listForUser(userId, limit = 25) {
    return this.db.all(
      `SELECT cl.*, c1.full_name AS caller_name, c1.avatar_url AS caller_avatar,
              c2.full_name AS callee_name, c2.avatar_url AS callee_avatar
       FROM call_logs cl
       JOIN users c1 ON c1.id = cl.caller_id
       JOIN users c2 ON c2.id = cl.callee_id
       WHERE cl.caller_id = ? OR cl.callee_id = ?
       ORDER BY cl.started_at DESC
       LIMIT ?`,
      [Number(userId), Number(userId), Number(limit)]
    ).map((r) => ({
      ...r,
      id: Number(r.id),
      caller_id: Number(r.caller_id),
      callee_id: Number(r.callee_id),
      duration_seconds: Number(r.duration_seconds || 0),
    }));
  }
}

module.exports = CallLogRepository;
