class StoryRepository {
  constructor(db) {
    this.db = db;
  }

  create({ userId, caption = '', bgColor = 'linear-gradient(135deg,#1877f2,#42b72a)', mediaUrl = '', mediaType = 'text' }) {
    const res = this.db.run(
      `INSERT INTO stories (user_id, caption, bg_color, media_url, media_type)
       VALUES (?, ?, ?, ?, ?)`,
      [Number(userId), String(caption || ''), String(bgColor || ''), String(mediaUrl || ''), String(mediaType || 'text')]
    );
    return this.findById(res.lastInsertRowid);
  }

  findById(storyId) {
    const row = this.db.get(
      `SELECT s.*, u.full_name AS author_name, u.avatar_url AS author_avatar,
              (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id) AS view_count
       FROM stories s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`,
      [Number(storyId)]
    );
    if (!row) return null;
    return {
      ...row,
      id: Number(row.id),
      user_id: Number(row.user_id),
      view_count: Number(row.view_count || 0),
    };
  }

  listActive(viewerId) {
    const rows = this.db.all(
      `SELECT s.*, u.full_name AS author_name, u.avatar_url AS author_avatar,
              (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id) AS view_count,
              (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id AND sv.user_id = ?) AS viewed_by_me
       FROM stories s
       JOIN users u ON u.id = s.user_id
       WHERE s.expires_at > datetime('now')
       ORDER BY s.created_at DESC`,
      [Number(viewerId || 0)]
    );
    return rows.map((r) => ({
      ...r,
      id: Number(r.id),
      user_id: Number(r.user_id),
      view_count: Number(r.view_count || 0),
      viewed_by_me: Number(r.viewed_by_me || 0) > 0,
    }));
  }

  markViewed(storyId, userId) {
    this.db.run(
      `INSERT OR IGNORE INTO story_views (story_id, user_id) VALUES (?, ?)`,
      [Number(storyId), Number(userId)]
    );
    return this.findById(storyId);
  }

  delete(storyId, userId) {
    const res = this.db.run('DELETE FROM stories WHERE id = ? AND user_id = ?', [
      Number(storyId),
      Number(userId),
    ]);
    return res.changes > 0;
  }
}

module.exports = StoryRepository;
