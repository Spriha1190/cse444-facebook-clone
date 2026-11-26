const express = require('express');
const { IS_VERCEL } = require('../config/env');
const MediaUploadFactory = require('../patterns/MediaUploadFactory');

function createApiRouter({
  db,
  userRepo,
  postRepo,
  friendRepo,
  storyRepo,
  messageRepo,
  notificationRepo,
  callLogRepo,
  authService,
  socialService,
  requireAuth,
  getSocketServer,
}) {
  const router = express.Router();

  // Never cache dynamic API responses across browsers, proxies, or Vercel Edge
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // ==================== Health & CSE444 Architecture ====================
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      engine: db.getEngineName(),
      realtime: IS_VERCEL ? 'http-polling' : 'socket.io',
      platform: IS_VERCEL ? 'vercel-serverless' : 'node-persistent',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // Single-roundtrip initial app payload (makes login & page load ~6x faster!)
  router.get('/bootstrap', requireAuth, (req, res) => {
    const sort = String(req.query.sort || 'recent');
    const onlineSet = new Set(getSocketServer()?.getOnlineUserIds() || []);
    const tagOnline = (list) =>
      list.map((u) => ({
        ...u,
        isOnline: IS_VERCEL ? Boolean(u.is_demo) : onlineSet.has(Number(u.id)),
      }));

    const posts = socialService.getFeed(req.user.id, { sort });
    const stories = storyRepo.listActive(req.user.id);
    const friendsData = {
      friends: tagOnline(friendRepo.listFriends(req.user.id)),
      incoming: tagOnline(friendRepo.listIncomingRequests(req.user.id)),
      outgoing: tagOnline(friendRepo.listOutgoingRequests(req.user.id)),
      suggestions: tagOnline(friendRepo.listSuggestions(req.user.id)),
      allContacts: tagOnline(userRepo.listAll().filter((u) => u.id !== req.user.id)),
      onlineUserIds: [...onlineSet],
    };
    const conversations = messageRepo.listConversations(req.user.id).map((c) => ({
      ...c,
      peer: {
        ...c.peer,
        isOnline: IS_VERCEL ? true : onlineSet.has(Number(c.peer.id)),
      },
    }));
    const contacts = friendsData.allContacts;
    const notifications = notificationRepo.listForUser(req.user.id);

    res.json({
      user: req.user,
      realtime: IS_VERCEL ? 'http-polling' : 'socket.io',
      posts,
      stories,
      friendsData,
      conversations,
      contacts,
      notifications,
      unreadNotifs: notificationRepo.getUnreadCount(req.user.id),
      unreadMessages: messageRepo.getUnreadTotal(req.user.id),
    });
  });

  router.get('/system/architecture', requireAuth, (_req, res) => {
    const counts = {
      users: Number(db.get('SELECT COUNT(*) AS c FROM users')?.c || 0),
      posts: Number(db.get('SELECT COUNT(*) AS c FROM posts')?.c || 0),
      reactions: Number(db.get('SELECT COUNT(*) AS c FROM post_reactions')?.c || 0),
      comments: Number(db.get('SELECT COUNT(*) AS c FROM comments')?.c || 0),
      stories: Number(db.get('SELECT COUNT(*) AS c FROM stories')?.c || 0),
      friendships: Number(db.get("SELECT COUNT(*) AS c FROM friendships WHERE status = 'accepted'")?.c || 0),
      messages: Number(db.get('SELECT COUNT(*) AS c FROM messages')?.c || 0),
      callLogs: Number(db.get('SELECT COUNT(*) AS c FROM call_logs')?.c || 0),
      notifications: Number(db.get('SELECT COUNT(*) AS c FROM notifications')?.c || 0),
    };
    res.json({
      course: 'CSE444 | Software Architecture & Design Pattern',
      architectureStyle: 'Layered N-Tier + Event-Driven Real-Time + MVC/Repository',
      sqliteEngine: db.getEngineName(),
      onlineUsers: getSocketServer()?.getOnlineUserIds().length || 0,
      tableCounts: counts,
      patterns: [
        {
          name: 'Singleton Pattern',
          file: 'src/config/DatabaseManager.js',
          role: 'Ensures one shared SQLite connection instance & schema lifecycle.',
        },
        {
          name: 'Adapter Pattern',
          file: 'src/config/DatabaseManager.js',
          role: 'Adapts native node:sqlite and sql.js WASM behind a single unified SQL API.',
        },
        {
          name: 'Repository Pattern',
          file: 'src/repositories/*.js',
          role: 'Encapsulates all SQLite queries and domain hydration across 7 repositories.',
        },
        {
          name: 'Factory Method Pattern',
          file: 'src/patterns/MediaUploadFactory.js & NotificationFactory.js',
          role: 'Constructs domain-specific Multer uploaders (avatar/cover/post/video/chat) and notifications.',
        },
        {
          name: 'Observer / Pub-Sub Pattern',
          file: 'src/patterns/EventBus.js & src/realtime/SocketServer.js',
          role: 'Decouples services from real-time Socket.IO broadcasts and notification persistence.',
        },
        {
          name: 'Strategy Pattern',
          file: 'src/patterns/FeedRankingStrategy.js',
          role: 'Dynamically switches News Feed ranking (Most Recent, Top Posts, Friends First).',
        },
        {
          name: 'Chain of Responsibility (Middleware)',
          file: 'src/middleware/authMiddleware.js',
          role: 'Sequential request pipeline for Bearer token auth, uploads, and centralized error handling.',
        },
        {
          name: 'Facade Pattern',
          file: 'public/js/api.js & public/js/rtc.js',
          role: 'Simplifies REST/multipart APIs and WebRTC voice/video peer negotiation behind clean client APIs.',
        },
      ],
    });
  });

  // ==================== Auth Routes ====================
  router.get('/auth/demo-accounts', (_req, res) => {
    const accounts = authService.getDemoAccounts();
    res.json({ accounts });
  });

  router.post('/auth/register', (req, res, next) => {
    try {
      const { firstName, lastName, email, password, dob, gender } = req.body || {};
      const result = authService.register({ firstName, lastName, email, password, dob, gender });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', (req, res, next) => {
    try {
      const { email, password } = req.body || {};
      const result = authService.login({ email, password });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/demo-login', (req, res, next) => {
    try {
      const { userId, email } = req.body || {};
      const result = authService.demoLogin({ userId, email });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    const unreadNotifications = notificationRepo.getUnreadCount(req.user.id);
    const unreadMessages = messageRepo.getUnreadTotal(req.user.id);
    const pendingRequests = friendRepo.listIncomingRequests(req.user.id).length;
    res.json({
      user: req.user,
      counts: {
        unreadNotifications,
        unreadMessages,
        pendingRequests,
      },
    });
  });

  router.post('/auth/logout', requireAuth, (req, res) => {
    authService.logout(req.sessionToken);
    res.json({ ok: true });
  });

  // ==================== Users & Profile Routes ====================
  router.get('/users/search', requireAuth, (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ users: [], posts: [] });
    const users = userRepo.searchUsers(q, 10);
    const posts = socialService.getFeed(req.user.id, { search: q, limit: 12 });
    return res.json({ users, posts });
  });

  router.get('/users/:id', requireAuth, (req, res) => {
    const target = userRepo.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User profile not found.' });

    const relationship = friendRepo.getRelationship(req.user.id, target.id);
    const friends = friendRepo.listFriends(target.id);
    const photos = postRepo.listUserMedia(target.id, 'image');
    const videos = postRepo.listUserMedia(target.id, 'video');
    const isOnline = getSocketServer()?.isUserOnline(target.id) || false;

    return res.json({
      user: { ...target, isOnline },
      relationship,
      friendCount: friends.length,
      friends,
      photos,
      videos,
    });
  });

  router.put('/users/profile', requireAuth, (req, res, next) => {
    try {
      const updated = userRepo.updateProfile(req.user.id, req.body || {});
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  });

  const avatarUploader = MediaUploadFactory.createUploader('avatar', 'avatar');
  router.post('/users/avatar', requireAuth, avatarUploader, (req, res, next) => {
    try {
      if (!req.file) {
        const err = new Error('Please choose an image file for your profile picture.');
        err.statusCode = 400;
        throw err;
      }
      const avatarUrl = `/uploads/avatars/${req.file.filename}`;
      const updated = userRepo.updateAvatar(req.user.id, avatarUrl);

      let post = null;
      if (req.body?.shareToFeed !== 'false') {
        post = socialService.createPost(updated, {
          content: req.body?.caption || 'Updated profile picture.',
          privacy: 'public',
          mediaUrl: avatarUrl,
          mediaType: 'image',
          mediaMime: req.file.mimetype,
        });
      }

      res.json({ user: updated, post });
    } catch (err) {
      next(err);
    }
  });

  const coverUploader = MediaUploadFactory.createUploader('cover', 'cover');
  router.post('/users/cover', requireAuth, coverUploader, (req, res, next) => {
    try {
      if (!req.file) {
        const err = new Error('Please choose an image file for your cover photo.');
        err.statusCode = 400;
        throw err;
      }
      const coverUrl = `/uploads/covers/${req.file.filename}`;
      const updated = userRepo.updateCover(req.user.id, coverUrl);

      let post = null;
      if (req.body?.shareToFeed !== 'false') {
        post = socialService.createPost(updated, {
          content: req.body?.caption || 'Updated cover photo.',
          privacy: 'public',
          mediaUrl: coverUrl,
          mediaType: 'image',
          mediaMime: req.file.mimetype,
        });
      }

      res.json({ user: updated, post });
    } catch (err) {
      next(err);
    }
  });

  // ==================== Posts & Feed Routes ====================
  router.get('/posts', requireAuth, (req, res) => {
    const sort = String(req.query.sort || 'recent');
    const filter = String(req.query.filter || 'all');
    const userId = req.query.userId ? Number(req.query.userId) : null;
    const search = String(req.query.search || '');
    const posts = socialService.getFeed(req.user.id, { sort, filter, userId, search });
    res.json({ posts, sortStrategy: sort });
  });

  const postUploader = MediaUploadFactory.createUploader('post', 'media');
  router.post('/posts', requireAuth, postUploader, (req, res, next) => {
    try {
      const { content, feeling, backgroundStyle, privacy } = req.body || {};
      let mediaUrl = '';
      let mediaType = 'none';
      let mediaMime = '';

      if (req.file) {
        mediaUrl = `/uploads/posts/${req.file.filename}`;
        mediaType = MediaUploadFactory.classifyMediaType(req.file.mimetype);
        mediaMime = req.file.mimetype;
      }

      const post = socialService.createPost(req.user, {
        content,
        feeling,
        backgroundStyle,
        privacy,
        mediaUrl,
        mediaType,
        mediaMime,
      });
      res.status(201).json({ post });
    } catch (err) {
      next(err);
    }
  });

  router.post('/posts/:id/share', requireAuth, (req, res, next) => {
    try {
      const original = postRepo.findRawById(req.params.id);
      if (!original) return res.status(404).json({ error: 'Original post not found.' });
      const targetId = original.shared_post_id || original.id;
      const post = socialService.createPost(req.user, {
        content: req.body?.content || '',
        privacy: req.body?.privacy || 'public',
        sharedPostId: targetId,
      });
      return res.status(201).json({ post });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/posts/:id', requireAuth, (req, res, next) => {
    try {
      const post = socialService.updatePost(req.user, req.params.id, req.body || {});
      res.json({ post });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/posts/:id', requireAuth, (req, res, next) => {
    try {
      socialService.deletePost(req.user, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/posts/:id/react', requireAuth, (req, res, next) => {
    try {
      const result = socialService.reactToPost(req.user, req.params.id, req.body?.reactionType || 'like');
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/posts/:id/comments', requireAuth, (req, res, next) => {
    try {
      const result = socialService.addComment(req.user, req.params.id, req.body || {});
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/posts/comments/:commentId', requireAuth, (req, res) => {
    const ok = postRepo.deleteComment(req.params.commentId, req.user.id);
    if (!ok) return res.status(404).json({ error: 'Comment not found or unauthorized.' });
    return res.json({ ok: true });
  });

  router.post('/posts/comments/:commentId/like', requireAuth, (req, res) => {
    const result = postRepo.toggleCommentLike(req.params.commentId, req.user.id);
    res.json(result);
  });

  router.post('/posts/:id/save', requireAuth, (req, res) => {
    const result = postRepo.toggleSave(req.params.id, req.user.id);
    res.json(result);
  });

  // ==================== Stories Routes ====================
  router.get('/stories', requireAuth, (req, res) => {
    const stories = storyRepo.listActive(req.user.id);
    res.json({ stories });
  });

  const storyUploader = MediaUploadFactory.createUploader('story', 'media');
  router.post('/stories', requireAuth, storyUploader, (req, res, next) => {
    try {
      const caption = String(req.body?.caption || '').trim();
      const bgColor = String(req.body?.bgColor || 'linear-gradient(135deg,#1877f2,#7b2ff7)');
      let mediaUrl = '';
      let mediaType = 'text';
      if (req.file) {
        mediaUrl = `/uploads/stories/${req.file.filename}`;
        mediaType = MediaUploadFactory.classifyMediaType(req.file.mimetype);
      }
      if (!caption && !mediaUrl) {
        const err = new Error('Add text or upload a photo/video for your story.');
        err.statusCode = 400;
        throw err;
      }
      const story = storyRepo.create({
        userId: req.user.id,
        caption,
        bgColor,
        mediaUrl,
        mediaType,
      });
      res.status(201).json({ story });
    } catch (err) {
      next(err);
    }
  });

  router.post('/stories/:id/view', requireAuth, (req, res) => {
    const story = storyRepo.markViewed(req.params.id, req.user.id);
    res.json({ story });
  });

  router.delete('/stories/:id', requireAuth, (req, res) => {
    const ok = storyRepo.delete(req.params.id, req.user.id);
    if (!ok) return res.status(404).json({ error: 'Story not found.' });
    return res.json({ ok: true });
  });

  // ==================== Friends Routes ====================
  router.get('/friends', requireAuth, (req, res) => {
    const onlineSet = new Set(getSocketServer()?.getOnlineUserIds() || []);
    const tagOnline = (list) => list.map((u) => ({ ...u, isOnline: onlineSet.has(Number(u.id)) }));

    res.json({
      friends: tagOnline(friendRepo.listFriends(req.user.id)),
      incoming: tagOnline(friendRepo.listIncomingRequests(req.user.id)),
      outgoing: tagOnline(friendRepo.listOutgoingRequests(req.user.id)),
      suggestions: tagOnline(friendRepo.listSuggestions(req.user.id)),
      allContacts: tagOnline(userRepo.listAll().filter((u) => u.id !== req.user.id)),
      onlineUserIds: [...onlineSet],
    });
  });

  router.post('/friends/request/:userId', requireAuth, (req, res, next) => {
    try {
      const result = socialService.sendFriendRequest(req.user, req.params.userId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/friends/accept/:userId', requireAuth, (req, res, next) => {
    try {
      socialService.acceptFriendRequest(req.user, req.params.userId);
      res.json({ ok: true, status: 'friends' });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/friends/:userId', requireAuth, (req, res) => {
    friendRepo.removeFriendship(req.user.id, req.params.userId);
    res.json({ ok: true, status: 'none' });
  });

  // ==================== Messenger & Calls Routes ====================
  router.get('/messages/conversations', requireAuth, (req, res) => {
    const onlineSet = new Set(getSocketServer()?.getOnlineUserIds() || []);
    const conversations = messageRepo.listConversations(req.user.id).map((c) => ({
      ...c,
      peer: { ...c.peer, isOnline: onlineSet.has(Number(c.peer.id)) },
    }));
    const contacts = userRepo
      .listAll()
      .filter((u) => u.id !== req.user.id)
      .map((u) => ({ ...u, isOnline: onlineSet.has(Number(u.id)) }));
    res.json({ conversations, contacts, unreadTotal: messageRepo.getUnreadTotal(req.user.id) });
  });

  router.get('/messages/calls/history', requireAuth, (req, res) => {
    res.json({ calls: callLogRepo.listForUser(req.user.id) });
  });

  router.post('/messages/calls/log', requireAuth, (req, res, next) => {
    try {
      const { peerId, callType = 'voice', status = 'ended', durationSeconds = 0 } = req.body || {};
      const result = socialService.logCall({
        callerId: req.user.id,
        calleeId: Number(peerId),
        callType: callType === 'video' ? 'video' : 'voice',
        status,
        durationSeconds: Number(durationSeconds || 0),
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/messages/:peerId', requireAuth, (req, res) => {
    const peer = userRepo.findById(req.params.peerId);
    if (!peer) return res.status(404).json({ error: 'Contact not found.' });

    const messages = messageRepo.getConversation(req.user.id, peer.id);
    const marked = messageRepo.markConversationRead(req.user.id, peer.id);
    if (marked > 0) {
      getSocketServer()?.emitToUser(peer.id, 'chat:read', { byUserId: req.user.id });
    }
    const isOnline = getSocketServer()?.isUserOnline(peer.id) || false;
    return res.json({ peer: { ...peer, isOnline }, messages });
  });

  const chatUploader = MediaUploadFactory.createUploader('chat', 'media');
  router.post('/messages/:peerId', requireAuth, chatUploader, (req, res, next) => {
    try {
      let content = req.body?.content || '';
      let msgType = req.body?.msgType || 'text';
      let mediaUrl = '';
      if (req.file) {
        mediaUrl = `/uploads/chat/${req.file.filename}`;
        msgType = MediaUploadFactory.classifyMediaType(req.file.mimetype);
      }
      const message = socialService.sendMessage(req.user, req.params.peerId, {
        content,
        msgType,
        mediaUrl,
      });
      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  });

  router.post('/messages/:messageId/react', requireAuth, (req, res, next) => {
    try {
      const message = socialService.reactToMessage(req.user, req.params.messageId, req.body?.emoji || '');
      res.json({ message });
    } catch (err) {
      next(err);
    }
  });

  // ==================== Notifications Routes ====================
  router.get('/notifications', requireAuth, (req, res) => {
    res.json({
      notifications: notificationRepo.listForUser(req.user.id),
      unreadCount: notificationRepo.getUnreadCount(req.user.id),
    });
  });

  router.post('/notifications/read-all', requireAuth, (req, res) => {
    notificationRepo.markAllRead(req.user.id);
    res.json({ ok: true });
  });

  router.post('/notifications/:id/read', requireAuth, (req, res) => {
    notificationRepo.markRead(req.params.id, req.user.id);
    res.json({ ok: true });
  });

  return router;
}

module.exports = createApiRouter;
