class MessageRepository {
  constructor(db) {
    this.db = db;
  }

  send({ senderId, receiverId, content = '', msgType = 'text', mediaUrl = '' }) {
    const res = this.db.run(
      `INSERT INTO messages (sender_id, receiver_id, content, msg_type, media_url)
       VALUES (?, ?, ?, ?, ?)`,
      [Number(senderId), Number(receiverId), String(content || ''), String(msgType || 'text'), String(mediaUrl || '')]
    );
    return this.findById(res.lastInsertRowid);
  }

  findById(messageId) {
    const row = this.db.get(
      `SELECT m.*, s.full_name AS sender_name, s.avatar_url AS sender_avatar,
              r.full_name AS receiver_name, r.avatar_url AS receiver_avatar
       FROM messages m
       JOIN users s ON s.id = m.sender_id
       JOIN users r ON r.id = m.receiver_id
       WHERE m.id = ?`,
      [Number(messageId)]
    );
    if (!row) return null;
    return {
      ...row,
      id: Number(row.id),
      sender_id: Number(row.sender_id),
      receiver_id: Number(row.receiver_id),
      is_read: Boolean(row.is_read),
    };
  }

  getConversation(userA, userB, limit = 100) {
    const rows = this.db.all(
      `SELECT m.*, s.full_name AS sender_name, s.avatar_url AS sender_avatar
       FROM messages m
       JOIN users s ON s.id = m.sender_id
       WHERE (m.sender_id = ? AND m.receiver_id = ?)
          OR (m.sender_id = ? AND m.receiver_id = ?)
       ORDER BY m.created_at ASC, m.id ASC
       LIMIT ?`,
      [Number(userA), Number(userB), Number(userB), Number(userA), Number(limit)]
    );
    return rows.map((row) => ({
      ...row,
      id: Number(row.id),
      sender_id: Number(row.sender_id),
      receiver_id: Number(row.receiver_id),
      is_read: Boolean(row.is_read),
    }));
  }

  markConversationRead(viewerId, peerId) {
    const res = this.db.run(
      `UPDATE messages
       SET is_read = 1
       WHERE receiver_id = ? AND sender_id = ? AND is_read = 0`,
      [Number(viewerId), Number(peerId)]
    );
    return res.changes;
  }

  reactToMessage(messageId, emoji) {
    this.db.run('UPDATE messages SET reaction = ? WHERE id = ?', [
      String(emoji || '').slice(0, 12),
      Number(messageId),
    ]);
    return this.findById(messageId);
  }

  listConversations(userId) {
    const uid = Number(userId);
    const peerRows = this.db.all(
      `SELECT DISTINCT CASE WHEN sender_id = ? THEN receiver_id ELSE sender_id END AS peer_id
       FROM messages
       WHERE sender_id = ? OR receiver_id = ?`,
      [uid, uid, uid]
    );

    const conversations = [];
    for (const { peer_id } of peerRows) {
      const peerId = Number(peer_id);
      const peer = this.db.get(
        'SELECT id, full_name, avatar_url, is_verified, last_seen FROM users WHERE id = ?',
        [peerId]
      );
      if (!peer) continue;
      const lastMessage = this.db.get(
        `SELECT * FROM messages
         WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [uid, peerId, peerId, uid]
      );
      const unreadRow = this.db.get(
        `SELECT COUNT(*) AS cnt FROM messages WHERE receiver_id = ? AND sender_id = ? AND is_read = 0`,
        [uid, peerId]
      );
      conversations.push({
        peer: {
          ...peer,
          id: Number(peer.id),
          is_verified: Boolean(peer.is_verified),
        },
        lastMessage: lastMessage
          ? {
              ...lastMessage,
              id: Number(lastMessage.id),
              sender_id: Number(lastMessage.sender_id),
              receiver_id: Number(lastMessage.receiver_id),
              is_read: Boolean(lastMessage.is_read),
            }
          : null,
        unreadCount: Number(unreadRow?.cnt || 0),
      });
    }

    conversations.sort((a, b) => {
      const ta = a.lastMessage ? new Date(a.lastMessage.created_at + 'Z').getTime() : 0;
      const tb = b.lastMessage ? new Date(b.lastMessage.created_at + 'Z').getTime() : 0;
      return tb - ta;
    });

    return conversations;
  }

  getUnreadTotal(userId) {
    const row = this.db.get(
      'SELECT COUNT(*) AS cnt FROM messages WHERE receiver_id = ? AND is_read = 0',
      [Number(userId)]
    );
    return Number(row?.cnt || 0);
  }
}

module.exports = MessageRepository;
