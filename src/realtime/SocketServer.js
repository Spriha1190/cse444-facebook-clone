const { Server } = require('socket.io');
const { eventBus, EVENTS } = require('../patterns/EventBus');

/**
 * Observer Pattern + Real-Time WebRTC Signaling Server:
 * Subscribes to DomainEventBus events and pushes real-time notifications,
 * chat messages, feed interactions, online presence, and WebRTC voice/video signaling.
 */
class SocketServer {
  constructor(httpServer, { userRepo, messageRepo, callLogRepo, socialService }) {
    this.io = new Server(httpServer, {
      cors: { origin: true, credentials: true },
      pingTimeout: 25000,
      pingInterval: 10000,
    });
    this.userRepo = userRepo;
    this.messageRepo = messageRepo;
    this.callLogRepo = callLogRepo;
    this.socialService = socialService;

    // Map<userId, Set<socketId>>
    this.onlineSockets = new Map();
    // Map<callId, { id, callerId, calleeId, callType, startedAt, connectedAt }>
    this.activeCalls = new Map();

    this._setupAuthMiddleware();
    this._setupConnectionHandlers();
    this._subscribeToDomainEvents();
  }

  getOnlineUserIds() {
    return [...this.onlineSockets.keys()];
  }

  isUserOnline(userId) {
    const set = this.onlineSockets.get(Number(userId));
    return Boolean(set && set.size > 0);
  }

  emitToUser(userId, event, payload) {
    this.io.to(`user:${Number(userId)}`).emit(event, payload);
  }

  _setupAuthMiddleware() {
    this.io.use((socket, next) => {
      const token = socket.handshake.auth?.token || socket.handshake.query?.token;
      const user = this.userRepo.findUserBySessionToken(token);
      if (!user) {
        return next(new Error('Unauthorized socket connection'));
      }
      socket.user = user;
      return next();
    });
  }

  _setupConnectionHandlers() {
    this.io.on('connection', (socket) => {
      const user = socket.user;
      const uid = Number(user.id);

      socket.join(`user:${uid}`);
      if (!this.onlineSockets.has(uid)) {
        this.onlineSockets.set(uid, new Set());
      }
      this.onlineSockets.get(uid).add(socket.id);
      this.userRepo.touchLastSeen(uid);

      // Broadcast updated online presence list
      this.io.emit('presence:update', { onlineUserIds: this.getOnlineUserIds() });

      // Typing indicator
      socket.on('chat:typing', ({ toUserId, isTyping }) => {
        if (!toUserId) return;
        this.emitToUser(toUserId, 'chat:typing', {
          fromUserId: uid,
          fromName: user.full_name,
          isTyping: Boolean(isTyping),
        });
      });

      // Read receipt
      socket.on('chat:mark_read', ({ peerId }) => {
        if (!peerId) return;
        const count = this.messageRepo.markConversationRead(uid, peerId);
        if (count > 0) {
          this.emitToUser(peerId, 'chat:read', { byUserId: uid });
        }
      });

      // ============== WebRTC Voice & Video Call Signaling ==============
      socket.on('call:initiate', ({ toUserId, callType = 'voice' }) => {
        const targetId = Number(toUserId);
        if (!targetId || targetId === uid) return;

        const targetUser = this.userRepo.findById(targetId);
        if (!targetUser) return;

        const safeType = callType === 'video' ? 'video' : 'voice';
        const callRecord = this.callLogRepo.create({
          callerId: uid,
          calleeId: targetId,
          callType: safeType,
          status: 'ringing',
        });

        this.activeCalls.set(callRecord.id, {
          id: callRecord.id,
          callerId: uid,
          calleeId: targetId,
          callType: safeType,
          startedAt: Date.now(),
          connectedAt: null,
        });

        const peerOnline = this.isUserOnline(targetId);
        socket.emit('call:created', {
          callId: callRecord.id,
          callType: safeType,
          peer: targetUser,
          peerOnline,
        });

        if (peerOnline) {
          this.emitToUser(targetId, 'call:incoming', {
            callId: callRecord.id,
            callType: safeType,
            caller: user,
          });
        }
      });

      socket.on('call:accept', ({ toUserId, callId }) => {
        const call = this.activeCalls.get(Number(callId));
        if (call) {
          call.connectedAt = Date.now();
        }
        this.emitToUser(toUserId, 'call:accepted', {
          callId: Number(callId),
          byUser: user,
        });
      });

      socket.on('call:decline', ({ toUserId, callId, reason = 'declined' }) => {
        const cid = Number(callId);
        const call = this.activeCalls.get(cid);
        if (call) {
          this.activeCalls.delete(cid);
          this.callLogRepo.finish(cid, { status: 'declined', durationSeconds: 0 });
          const icon = call.callType === 'video' ? '📹' : '📞';
          const msg = this.messageRepo.send({
            senderId: call.callerId,
            receiverId: call.calleeId,
            content: `${icon} Declined ${call.callType} call`,
            msgType: 'call_log',
          });
          eventBus.publish(EVENTS.MESSAGE_SENT, { message: msg });
        }
        this.emitToUser(toUserId, 'call:declined', {
          callId: cid,
          byUserId: uid,
          reason,
        });
      });

      socket.on('call:offer', ({ toUserId, callId, sdp }) => {
        this.emitToUser(toUserId, 'call:offer', {
          callId: Number(callId),
          fromUserId: uid,
          sdp,
        });
      });

      socket.on('call:answer', ({ toUserId, callId, sdp }) => {
        this.emitToUser(toUserId, 'call:answer', {
          callId: Number(callId),
          fromUserId: uid,
          sdp,
        });
      });

      socket.on('call:ice-candidate', ({ toUserId, callId, candidate }) => {
        this.emitToUser(toUserId, 'call:ice-candidate', {
          callId: Number(callId),
          fromUserId: uid,
          candidate,
        });
      });

      socket.on('call:toggle-media', ({ toUserId, callId, audioEnabled, videoEnabled }) => {
        this.emitToUser(toUserId, 'call:toggle-media', {
          callId: Number(callId),
          fromUserId: uid,
          audioEnabled,
          videoEnabled,
        });
      });

      socket.on('call:end', ({ toUserId, callId, durationSeconds = 0 }) => {
        const cid = Number(callId);
        const call = this.activeCalls.get(cid);
        if (call) {
          this.activeCalls.delete(cid);
          const computedDuration = call.connectedAt
            ? Math.max(1, Math.round((Date.now() - call.connectedAt) / 1000))
            : Math.max(0, Number(durationSeconds || 0));
          const finalStatus = computedDuration > 0 ? 'ended' : 'missed';
          this.callLogRepo.finish(cid, { status: finalStatus, durationSeconds: computedDuration });

          const icon = call.callType === 'video' ? '📹' : '📞';
          const label = call.callType === 'video' ? 'Video call' : 'Voice call';
          const mins = Math.floor(computedDuration / 60);
          const secs = String(computedDuration % 60).padStart(2, '0');
          const summary =
            finalStatus === 'ended'
              ? `${icon} ${label} · ${mins}:${secs}`
              : `${icon} Missed ${label.toLowerCase()}`;

          const msg = this.messageRepo.send({
            senderId: call.callerId,
            receiverId: call.calleeId,
            content: summary,
            msgType: 'call_log',
          });
          eventBus.publish(EVENTS.MESSAGE_SENT, { message: msg });
        }

        if (toUserId) {
          this.emitToUser(toUserId, 'call:ended', {
            callId: cid,
            byUserId: uid,
          });
        }
      });

      socket.on('disconnect', () => {
        const set = this.onlineSockets.get(uid);
        if (set) {
          set.delete(socket.id);
          if (set.size === 0) {
            this.onlineSockets.delete(uid);
            this.userRepo.touchLastSeen(uid);
          }
        }
        this.io.emit('presence:update', { onlineUserIds: this.getOnlineUserIds() });
      });
    });
  }

  _subscribeToDomainEvents() {
    eventBus.subscribe(EVENTS.POST_CREATED, ({ post }) => {
      if (post.privacy !== 'only_me') {
        this.io.emit('feed:post_created', { postId: post.id, userId: post.user_id });
      }
    });

    eventBus.subscribe(EVENTS.POST_UPDATED, ({ post }) => {
      this.io.emit('feed:post_updated', { postId: post.id });
    });

    eventBus.subscribe(EVENTS.POST_DELETED, ({ postId }) => {
      this.io.emit('feed:post_deleted', { postId });
    });

    eventBus.subscribe(EVENTS.POST_REACTED, ({ postId, post }) => {
      this.io.emit('feed:post_reacted', {
        postId,
        reactionCount: post.reactionCount,
        reactionCounts: post.reactionCounts,
      });
    });

    eventBus.subscribe(EVENTS.COMMENT_ADDED, ({ postId, comment }) => {
      this.io.emit('feed:comment_added', { postId, comment });
    });

    eventBus.subscribe(EVENTS.MESSAGE_SENT, ({ message }) => {
      this.emitToUser(message.sender_id, 'chat:message', { message });
      this.emitToUser(message.receiver_id, 'chat:message', { message });
    });

    eventBus.subscribe(EVENTS.MESSAGE_REACTED, ({ message }) => {
      this.emitToUser(message.sender_id, 'chat:message_reacted', { message });
      this.emitToUser(message.receiver_id, 'chat:message_reacted', { message });
    });

    eventBus.subscribe(EVENTS.NOTIFICATION_CREATED, (notification) => {
      this.emitToUser(notification.user_id, 'notification:new', { notification });
    });

    eventBus.subscribe(EVENTS.FRIEND_REQUESTED, ({ fromUserId, toUserId }) => {
      this.emitToUser(toUserId, 'friends:updated', { fromUserId });
    });

    eventBus.subscribe(EVENTS.FRIEND_ACCEPTED, ({ fromUserId, toUserId }) => {
      this.emitToUser(toUserId, 'friends:updated', { fromUserId });
      this.emitToUser(fromUserId, 'friends:updated', { toUserId });
    });
  }
}

module.exports = SocketServer;
