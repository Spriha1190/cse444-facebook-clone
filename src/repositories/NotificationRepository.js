class NotificationRepository {
  constructor(db) {
    this.db = db;
  }

  create({ user_id, actor_id, type, entity_id = null, text }) {
    const res = this.db.run(
      `INSERT INTO notifications (user_id, actor_id, type, entity_id, text)
       VALUES (?, ?, ?, ?, ?)`,
      [Number(user_id), Number(actor_id), String(type), entity_id ? Number(entity_id) : null, String(text)]
    );
    return this.findById(res.lastInsertRowid);
  }

  findById(id) {
    const row = this.db.get(
      `SELECT n.*, a.full_name AS actor_name, a.avatar_url AS actor_avatar
       FROM notifications n
       JOIN users a ON a.id = n.actor_id
       WHERE n.id = ?`,
      [Number(id)]
    );
    if (!row) return null;
    return {
      ...row,
      id: Number(row.id),
      user_id: Number(row.user_id),
      actor_id: Number(row.actor_id),
      entity_id: row.entity_id ? Number(row.entity_id) : null,
      is_read: Boolean(row.is_read),
    };
  }

  listForUser(userId, limit = 30) {
    const rows = this.db.all(
      `SELECT n.*, a.full_name AS actor_name, a.avatar_url AS actor_avatar
       FROM notifications n
       JOIN users a ON a.id = n.actor_id
       WHERE n.user_id = ?
       ORDER BY n.created_at DESC
       LIMIT ?`,
      [Number(userId), Number(limit)]
    );
    return rows.map((row) => ({
      ...row,
      id: Number(row.id),
      user_id: Number(row.user_id),
      actor_id: Number(row.actor_id),
      entity_id: row.entity_id ? Number(row.entity_id) : null,
      is_read: Boolean(row.is_read),
    }));
  }

  getUnreadCount(userId) {
    const row = this.db.get(
      'SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0',
      [Number(userId)]
    );
    return Number(row?.cnt || 0);
  }

  markRead(id, userId) {
    this.db.run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [
      Number(id),
      Number(userId),
    ]);
  }

  markAllRead(userId) {
    this.db.run('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [
      Number(userId),
    ]);
  }
}

module.exports = NotificationRepository;
