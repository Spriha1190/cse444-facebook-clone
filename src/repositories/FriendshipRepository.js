class FriendshipRepository {
  constructor(db) {
    this.db = db;
  }

  getRelationship(userA, userB) {
    if (Number(userA) === Number(userB)) return { status: 'self' };
    const row = this.db.get(
      `SELECT * FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?)
          OR (requester_id = ? AND addressee_id = ?)`,
      [Number(userA), Number(userB), Number(userB), Number(userA)]
    );
    if (!row) return { status: 'none' };
    if (row.status === 'accepted') return { status: 'friends', id: Number(row.id) };
    if (row.status === 'pending') {
      return Number(row.requester_id) === Number(userA)
        ? { status: 'outgoing_request', id: Number(row.id) }
        : { status: 'incoming_request', id: Number(row.id) };
    }
    return { status: 'none' };
  }

  sendRequest(requesterId, addresseeId) {
    const reqId = Number(requesterId);
    const addrId = Number(addresseeId);
    if (reqId === addrId) throw new Error('Cannot friend yourself.');

    const existing = this.db.get(
      `SELECT * FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?)
          OR (requester_id = ? AND addressee_id = ?)`,
      [reqId, addrId, addrId, reqId]
    );

    if (existing) {
      if (existing.status === 'accepted') return { status: 'friends', id: Number(existing.id) };
      if (existing.status === 'pending' && Number(existing.requester_id) === addrId) {
        // Mutual request -> accept automatically!
        this.db.run(
          `UPDATE friendships SET status = 'accepted', updated_at = datetime('now') WHERE id = ?`,
          [Number(existing.id)]
        );
        return { status: 'friends', id: Number(existing.id), autoAccepted: true };
      }
      if (existing.status === 'declined') {
        this.db.run(
          `UPDATE friendships SET requester_id = ?, addressee_id = ?, status = 'pending', updated_at = datetime('now') WHERE id = ?`,
          [reqId, addrId, Number(existing.id)]
        );
        return { status: 'outgoing_request', id: Number(existing.id) };
      }
      return { status: 'outgoing_request', id: Number(existing.id) };
    }

    const res = this.db.run(
      `INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, 'pending')`,
      [reqId, addrId]
    );
    return { status: 'outgoing_request', id: res.lastInsertRowid };
  }

  acceptRequest(userId, requesterId) {
    const res = this.db.run(
      `UPDATE friendships
       SET status = 'accepted', updated_at = datetime('now')
       WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'`,
      [Number(requesterId), Number(userId)]
    );
    return res.changes > 0;
  }

  removeFriendship(userId, otherUserId) {
    const res = this.db.run(
      `DELETE FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?)
          OR (requester_id = ? AND addressee_id = ?)`,
      [Number(userId), Number(otherUserId), Number(otherUserId), Number(userId)]
    );
    return res.changes > 0;
  }

  getFriendIds(userId) {
    const rows = this.db.all(
      `SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS friend_id
       FROM friendships
       WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)`,
      [Number(userId), Number(userId), Number(userId)]
    );
    return rows.map((r) => Number(r.friend_id));
  }

  listFriends(userId) {
    return this.db.all(
      `SELECT u.id, u.first_name, u.last_name, u.full_name, u.avatar_url, u.bio, u.education,
              u.location, u.is_verified, u.last_seen
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
       WHERE f.status = 'accepted' AND (f.requester_id = ? OR f.addressee_id = ?)
       ORDER BY u.full_name ASC`,
      [Number(userId), Number(userId), Number(userId)]
    ).map((u) => ({ ...u, id: Number(u.id), is_verified: Boolean(u.is_verified) }));
  }

  listIncomingRequests(userId) {
    return this.db.all(
      `SELECT f.id AS friendship_id, f.created_at AS requested_at,
              u.id, u.full_name, u.avatar_url, u.bio, u.education, u.is_verified
       FROM friendships f
       JOIN users u ON u.id = f.requester_id
       WHERE f.addressee_id = ? AND f.status = 'pending'
       ORDER BY f.created_at DESC`,
      [Number(userId)]
    ).map((u) => ({ ...u, id: Number(u.id), is_verified: Boolean(u.is_verified) }));
  }

  listOutgoingRequests(userId) {
    return this.db.all(
      `SELECT f.id AS friendship_id, f.created_at AS requested_at,
              u.id, u.full_name, u.avatar_url, u.bio, u.education, u.is_verified
       FROM friendships f
       JOIN users u ON u.id = f.addressee_id
       WHERE f.requester_id = ? AND f.status = 'pending'
       ORDER BY f.created_at DESC`,
      [Number(userId)]
    ).map((u) => ({ ...u, id: Number(u.id), is_verified: Boolean(u.is_verified) }));
  }

  listSuggestions(userId) {
    return this.db.all(
      `SELECT u.id, u.full_name, u.avatar_url, u.bio, u.education, u.location, u.is_verified
       FROM users u
       WHERE u.id != ?
         AND u.id NOT IN (
           SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
           FROM friendships
           WHERE (requester_id = ? OR addressee_id = ?)
             AND status IN ('accepted', 'pending')
         )
       ORDER BY u.is_demo DESC, u.created_at DESC`,
      [Number(userId), Number(userId), Number(userId), Number(userId)]
    ).map((u) => ({ ...u, id: Number(u.id), is_verified: Boolean(u.is_verified) }));
  }
}

module.exports = FriendshipRepository;
