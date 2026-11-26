class PostRepository {
  constructor(db) {
    this.db = db;
  }

  create({
    userId,
    content = '',
    feeling = '',
    backgroundStyle = '',
    privacy = 'public',
    mediaUrl = '',
    mediaType = 'none',
    mediaMime = '',
    sharedPostId = null,
  }) {
    const res = this.db.run(
      `INSERT INTO posts
       (user_id, content, feeling, background_style, privacy, media_url, media_type, media_mime, shared_post_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(userId),
        String(content || ''),
        String(feeling || ''),
        String(backgroundStyle || ''),
        String(privacy || 'public'),
        String(mediaUrl || ''),
        String(mediaType || 'none'),
        String(mediaMime || ''),
        sharedPostId ? Number(sharedPostId) : null,
      ]
    );
    return this.findById(res.lastInsertRowid, userId);
  }

  findRawById(postId) {
    return this.db.get('SELECT * FROM posts WHERE id = ?', [Number(postId)]);
  }

  update(postId, userId, { content, privacy, feeling }) {
    const existing = this.findRawById(postId);
    if (!existing || Number(existing.user_id) !== Number(userId)) return null;

    this.db.run(
      `UPDATE posts
       SET content = ?, privacy = ?, feeling = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`,
      [
        content !== undefined ? String(content) : existing.content,
        privacy !== undefined ? String(privacy) : existing.privacy,
        feeling !== undefined ? String(feeling) : existing.feeling,
        Number(postId),
        Number(userId),
      ]
    );
    return this.findById(postId, userId);
  }

  delete(postId, userId) {
    const res = this.db.run('DELETE FROM posts WHERE id = ? AND user_id = ?', [
      Number(postId),
      Number(userId),
    ]);
    return res.changes > 0;
  }

  _hydratePosts(rows, viewerId, includeShared = true) {
    if (!rows.length) return [];

    const postIds = rows.map((r) => Number(r.id));
    const placeholders = postIds.map(() => '?').join(',');

    // Reactions
    const reactionRows = this.db.all(
      `SELECT pr.post_id, pr.user_id, pr.reaction_type, u.full_name, u.avatar_url
       FROM post_reactions pr
       JOIN users u ON u.id = pr.user_id
       WHERE pr.post_id IN (${placeholders})`,
      postIds
    );
    const reactionsByPost = new Map();
    for (const r of reactionRows) {
      const pid = Number(r.post_id);
      if (!reactionsByPost.has(pid)) reactionsByPost.set(pid, []);
      reactionsByPost.get(pid).push({
        user_id: Number(r.user_id),
        reaction_type: r.reaction_type,
        full_name: r.full_name,
        avatar_url: r.avatar_url,
      });
    }

    // Comments + comment likes
    const commentRows = this.db.all(
      `SELECT c.*, u.full_name AS author_name, u.avatar_url AS author_avatar, u.is_verified AS author_verified,
              (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) AS like_count,
              (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = ?) AS viewer_liked
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.post_id IN (${placeholders})
       ORDER BY c.created_at ASC`,
      [Number(viewerId || 0), ...postIds]
    );
    const commentsByPost = new Map();
    for (const c of commentRows) {
      const pid = Number(c.post_id);
      if (!commentsByPost.has(pid)) commentsByPost.set(pid, []);
      commentsByPost.get(pid).push({
        id: Number(c.id),
        post_id: pid,
        user_id: Number(c.user_id),
        parent_comment_id: c.parent_comment_id ? Number(c.parent_comment_id) : null,
        content: c.content,
        media_url: c.media_url,
        created_at: c.created_at,
        author_name: c.author_name,
        author_avatar: c.author_avatar,
        author_verified: Boolean(c.author_verified),
        like_count: Number(c.like_count || 0),
        viewer_liked: Number(c.viewer_liked || 0) > 0,
      });
    }

    // Share counts
    const shareRows = this.db.all(
      `SELECT shared_post_id, COUNT(*) AS cnt
       FROM posts
       WHERE shared_post_id IN (${placeholders})
       GROUP BY shared_post_id`,
      postIds
    );
    const sharesByPost = new Map(shareRows.map((s) => [Number(s.shared_post_id), Number(s.cnt)]));

    // Saved posts for viewer
    const savedRows = viewerId
      ? this.db.all(
          `SELECT post_id FROM saved_posts WHERE user_id = ? AND post_id IN (${placeholders})`,
          [Number(viewerId), ...postIds]
        )
      : [];
    const savedSet = new Set(savedRows.map((s) => Number(s.post_id)));

    // Shared parent posts
    const sharedParentMap = new Map();
    if (includeShared) {
      const parentIds = [...new Set(rows.map((r) => r.shared_post_id).filter(Boolean).map(Number))];
      if (parentIds.length) {
        const pPlaceholders = parentIds.map(() => '?').join(',');
        const parentRows = this.db.all(
          `SELECT p.*, u.full_name AS author_name, u.avatar_url AS author_avatar, u.is_verified AS author_verified
           FROM posts p
           JOIN users u ON u.id = p.user_id
           WHERE p.id IN (${pPlaceholders})`,
          parentIds
        );
        for (const p of parentRows) {
          sharedParentMap.set(Number(p.id), {
            id: Number(p.id),
            user_id: Number(p.user_id),
            content: p.content,
            feeling: p.feeling,
            background_style: p.background_style,
            media_url: p.media_url,
            media_type: p.media_type,
            created_at: p.created_at,
            author_name: p.author_name,
            author_avatar: p.author_avatar,
            author_verified: Boolean(p.author_verified),
          });
        }
      }
    }

    return rows.map((row) => {
      const pid = Number(row.id);
      const reactions = reactionsByPost.get(pid) || [];
      const reactionCounts = {};
      let viewerReaction = null;
      for (const r of reactions) {
        reactionCounts[r.reaction_type] = (reactionCounts[r.reaction_type] || 0) + 1;
        if (viewerId && Number(r.user_id) === Number(viewerId)) {
          viewerReaction = r.reaction_type;
        }
      }
      const comments = commentsByPost.get(pid) || [];

      return {
        id: pid,
        user_id: Number(row.user_id),
        content: row.content,
        feeling: row.feeling,
        background_style: row.background_style,
        privacy: row.privacy,
        media_url: row.media_url,
        media_type: row.media_type,
        media_mime: row.media_mime,
        shared_post_id: row.shared_post_id ? Number(row.shared_post_id) : null,
        shared_post: row.shared_post_id ? sharedParentMap.get(Number(row.shared_post_id)) || null : null,
        created_at: row.created_at,
        updated_at: row.updated_at,
        author_name: row.author_name,
        author_avatar: row.author_avatar,
        author_verified: Boolean(row.author_verified),
        reactions,
        reactionCounts,
        reactionCount: reactions.length,
        viewerReaction,
        comments,
        commentCount: comments.length,
        shareCount: sharesByPost.get(pid) || 0,
        isSaved: savedSet.has(pid),
      };
    });
  }

  findById(postId, viewerId) {
    const row = this.db.get(
      `SELECT p.*, u.full_name AS author_name, u.avatar_url AS author_avatar, u.is_verified AS author_verified
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ?`,
      [Number(postId)]
    );
    if (!row) return null;
    return this._hydratePosts([row], viewerId)[0];
  }

  listFeed(viewerId, { limit = 40, offset = 0, filter = 'all', userId = null, search = '' } = {}) {
    const params = [];
    const where = [];

    if (userId) {
      where.push('p.user_id = ?');
      params.push(Number(userId));
    }
    if (filter === 'video') {
      where.push(`p.media_type = 'video'`);
    } else if (filter === 'photo') {
      where.push(`p.media_type = 'image'`);
    } else if (filter === 'saved') {
      where.push('p.id IN (SELECT post_id FROM saved_posts WHERE user_id = ?)');
      params.push(Number(viewerId));
    }

    if (search) {
      where.push('(p.content LIKE ? OR u.full_name LIKE ? OR p.feeling LIKE ?)');
      const like = `%${search.trim()}%`;
      params.push(like, like, like);
    }

    // Privacy filter: show public, own posts, or friends' posts
    where.push(`(
      p.privacy = 'public'
      OR p.user_id = ?
      OR (p.privacy = 'friends' AND EXISTS (
        SELECT 1 FROM friendships f
        WHERE f.status = 'accepted'
          AND ((f.requester_id = ? AND f.addressee_id = p.user_id)
            OR (f.addressee_id = ? AND f.requester_id = p.user_id))
      ))
    )`);
    params.push(Number(viewerId), Number(viewerId), Number(viewerId));

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = this.db.all(
      `SELECT p.*, u.full_name AS author_name, u.avatar_url AS author_avatar, u.is_verified AS author_verified
       FROM posts p
       JOIN users u ON u.id = p.user_id
       ${whereSql}
       ORDER BY p.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, Number(limit), Number(offset)]
    );

    return this._hydratePosts(rows, viewerId);
  }

  toggleReaction(postId, userId, reactionType = 'like') {
    const valid = new Set(['like', 'love', 'care', 'haha', 'wow', 'sad', 'angry']);
    const rType = valid.has(reactionType) ? reactionType : 'like';
    const existing = this.db.get(
      'SELECT * FROM post_reactions WHERE post_id = ? AND user_id = ?',
      [Number(postId), Number(userId)]
    );

    let action = 'added';
    if (existing) {
      if (existing.reaction_type === rType) {
        this.db.run('DELETE FROM post_reactions WHERE id = ?', [Number(existing.id)]);
        action = 'removed';
      } else {
        this.db.run('UPDATE post_reactions SET reaction_type = ? WHERE id = ?', [
          rType,
          Number(existing.id),
        ]);
        action = 'updated';
      }
    } else {
      this.db.run(
        'INSERT INTO post_reactions (post_id, user_id, reaction_type) VALUES (?, ?, ?)',
        [Number(postId), Number(userId), rType]
      );
    }

    return {
      action,
      reactionType: action === 'removed' ? null : rType,
      post: this.findById(postId, userId),
    };
  }

  addComment({ postId, userId, content, parentCommentId = null, mediaUrl = '' }) {
    const res = this.db.run(
      `INSERT INTO comments (post_id, user_id, parent_comment_id, content, media_url)
       VALUES (?, ?, ?, ?, ?)`,
      [
        Number(postId),
        Number(userId),
        parentCommentId ? Number(parentCommentId) : null,
        String(content || ''),
        String(mediaUrl || ''),
      ]
    );
    const comment = this.db.get(
      `SELECT c.*, u.full_name AS author_name, u.avatar_url AS author_avatar, u.is_verified AS author_verified
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = ?`,
      [res.lastInsertRowid]
    );
    return {
      ...comment,
      id: Number(comment.id),
      post_id: Number(comment.post_id),
      user_id: Number(comment.user_id),
      parent_comment_id: comment.parent_comment_id ? Number(comment.parent_comment_id) : null,
      author_verified: Boolean(comment.author_verified),
      like_count: 0,
      viewer_liked: false,
    };
  }

  deleteComment(commentId, userId) {
    const res = this.db.run('DELETE FROM comments WHERE id = ? AND user_id = ?', [
      Number(commentId),
      Number(userId),
    ]);
    return res.changes > 0;
  }

  toggleCommentLike(commentId, userId) {
    const existing = this.db.get(
      'SELECT * FROM comment_likes WHERE comment_id = ? AND user_id = ?',
      [Number(commentId), Number(userId)]
    );
    if (existing) {
      this.db.run('DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?', [
        Number(commentId),
        Number(userId),
      ]);
      return { liked: false };
    }
    this.db.run('INSERT INTO comment_likes (comment_id, user_id) VALUES (?, ?)', [
      Number(commentId),
      Number(userId),
    ]);
    return { liked: true };
  }

  toggleSave(postId, userId) {
    const existing = this.db.get(
      'SELECT * FROM saved_posts WHERE user_id = ? AND post_id = ?',
      [Number(userId), Number(postId)]
    );
    if (existing) {
      this.db.run('DELETE FROM saved_posts WHERE user_id = ? AND post_id = ?', [
        Number(userId),
        Number(postId),
      ]);
      return { isSaved: false };
    }
    this.db.run('INSERT INTO saved_posts (user_id, post_id) VALUES (?, ?)', [
      Number(userId),
      Number(postId),
    ]);
    return { isSaved: true };
  }

  listUserMedia(userId, mediaType = 'image') {
    return this.db.all(
      `SELECT id, media_url, media_type, content, created_at
       FROM posts
       WHERE user_id = ? AND media_type = ? AND media_url != ''
       ORDER BY created_at DESC`,
      [Number(userId), mediaType]
    );
  }
}

module.exports = PostRepository;
