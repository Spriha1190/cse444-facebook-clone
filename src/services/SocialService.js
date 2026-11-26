const { eventBus, EVENTS } = require('../patterns/EventBus');
const { FeedRankingContext } = require('../patterns/FeedRankingStrategy');
const NotificationFactory = require('../patterns/NotificationFactory');

class SocialService {
  constructor({ postRepo, userRepo, friendRepo, storyRepo, messageRepo, notificationRepo, callLogRepo }) {
    this.postRepo = postRepo;
    this.userRepo = userRepo;
    this.friendRepo = friendRepo;
    this.storyRepo = storyRepo;
    this.messageRepo = messageRepo;
    this.notificationRepo = notificationRepo;
    this.callLogRepo = callLogRepo;
    this.feedRanker = new FeedRankingContext();
  }

  getFeed(viewerId, { sort = 'recent', filter = 'all', userId = null, search = '', limit = 50, offset = 0 } = {}) {
    const posts = this.postRepo.listFeed(viewerId, { filter, userId, search, limit, offset });
    const friendIds = new Set(this.friendRepo.getFriendIds(viewerId));
    return this.feedRanker.rankPosts(posts, sort, { viewerId, friendIds });
  }

  createPost(user, payload) {
    const content = String(payload.content || '').trim();
    const mediaUrl = payload.mediaUrl || '';
    const sharedPostId = payload.sharedPostId || null;

    if (!content && !mediaUrl && !sharedPostId) {
      const err = new Error('Write something, attach a photo/video, or share a post.');
      err.statusCode = 400;
      throw err;
    }

    const post = this.postRepo.create({
      userId: user.id,
      content,
      feeling: payload.feeling || '',
      backgroundStyle: mediaUrl ? '' : payload.backgroundStyle || '',
      privacy: ['public', 'friends', 'only_me'].includes(payload.privacy) ? payload.privacy : 'public',
      mediaUrl,
      mediaType: payload.mediaType || 'none',
      mediaMime: payload.mediaMime || '',
      sharedPostId,
    });

    eventBus.publish(EVENTS.POST_CREATED, { post, actor: user });

    if (sharedPostId && post.shared_post && post.shared_post.user_id !== user.id) {
      const notifPayload = NotificationFactory.create('share', {
        userId: post.shared_post.user_id,
        actorId: user.id,
        actorName: user.full_name,
        entityId: post.id,
      });
      if (notifPayload) {
        const saved = this.notificationRepo.create(notifPayload);
        eventBus.publish(EVENTS.NOTIFICATION_CREATED, saved);
      }
    }

    return post;
  }

  updatePost(user, postId, fields) {
    const updated = this.postRepo.update(postId, user.id, fields);
    if (!updated) {
      const err = new Error('Post not found or you do not have permission to edit it.');
      err.statusCode = 404;
      throw err;
    }
    eventBus.publish(EVENTS.POST_UPDATED, { post: updated });
    return updated;
  }

  deletePost(user, postId) {
    const ok = this.postRepo.delete(postId, user.id);
    if (!ok) {
      const err = new Error('Post not found or you do not have permission to delete it.');
      err.statusCode = 404;
      throw err;
    }
    eventBus.publish(EVENTS.POST_DELETED, { postId: Number(postId), userId: user.id });
    return true;
  }

  reactToPost(user, postId, reactionType) {
    const raw = this.postRepo.findRawById(postId);
    if (!raw) {
      const err = new Error('Post not found.');
      err.statusCode = 404;
      throw err;
    }

    const result = this.postRepo.toggleReaction(postId, user.id, reactionType);
    eventBus.publish(EVENTS.POST_REACTED, {
      postId: Number(postId),
      post: result.post,
      actor: user,
      action: result.action,
      reactionType: result.reactionType,
    });

    if (result.action !== 'removed' && Number(raw.user_id) !== Number(user.id)) {
      const notifPayload = NotificationFactory.create('reaction', {
        userId: raw.user_id,
        actorId: user.id,
        actorName: user.full_name,
        entityId: Number(postId),
        extra: { reactionType: result.reactionType },
      });
      if (notifPayload) {
        const saved = this.notificationRepo.create(notifPayload);
        eventBus.publish(EVENTS.NOTIFICATION_CREATED, saved);
      }
    }

    return result;
  }

  addComment(user, postId, { content, parentCommentId = null, mediaUrl = '' }) {
    const text = String(content || '').trim();
    if (!text && !mediaUrl) {
      const err = new Error('Comment cannot be empty.');
      err.statusCode = 400;
      throw err;
    }
    const raw = this.postRepo.findRawById(postId);
    if (!raw) {
      const err = new Error('Post not found.');
      err.statusCode = 404;
      throw err;
    }

    const comment = this.postRepo.addComment({
      postId,
      userId: user.id,
      content: text,
      parentCommentId,
      mediaUrl,
    });
    const post = this.postRepo.findById(postId, user.id);

    eventBus.publish(EVENTS.COMMENT_ADDED, { postId: Number(postId), comment, post });

    if (Number(raw.user_id) !== Number(user.id)) {
      const notifPayload = NotificationFactory.create('comment', {
        userId: raw.user_id,
        actorId: user.id,
        actorName: user.full_name,
        entityId: Number(postId),
        extra: { snippet: text },
      });
      if (notifPayload) {
        const saved = this.notificationRepo.create(notifPayload);
        eventBus.publish(EVENTS.NOTIFICATION_CREATED, saved);
      }
    }

    return { comment, post };
  }

  sendFriendRequest(user, targetId) {
    const target = this.userRepo.findById(targetId);
    if (!target) {
      const err = new Error('User not found.');
      err.statusCode = 404;
      throw err;
    }

    const result = this.friendRepo.sendRequest(user.id, target.id);
    const notifType = result.autoAccepted ? 'friend_accept' : 'friend_request';
    const notifPayload = NotificationFactory.create(notifType, {
      userId: target.id,
      actorId: user.id,
      actorName: user.full_name,
      entityId: user.id,
    });
    if (notifPayload) {
      const saved = this.notificationRepo.create(notifPayload);
      eventBus.publish(EVENTS.NOTIFICATION_CREATED, saved);
    }
    eventBus.publish(result.autoAccepted ? EVENTS.FRIEND_ACCEPTED : EVENTS.FRIEND_REQUESTED, {
      fromUserId: user.id,
      toUserId: target.id,
    });

    return result;
  }

  acceptFriendRequest(user, requesterId) {
    const ok = this.friendRepo.acceptRequest(user.id, requesterId);
    if (!ok) {
      const err = new Error('Pending friend request not found.');
      err.statusCode = 404;
      throw err;
    }
    const notifPayload = NotificationFactory.create('friend_accept', {
      userId: Number(requesterId),
      actorId: user.id,
      actorName: user.full_name,
      entityId: user.id,
    });
    if (notifPayload) {
      const saved = this.notificationRepo.create(notifPayload);
      eventBus.publish(EVENTS.NOTIFICATION_CREATED, saved);
    }
    eventBus.publish(EVENTS.FRIEND_ACCEPTED, {
      fromUserId: user.id,
      toUserId: Number(requesterId),
    });
    return true;
  }

  sendMessage(user, peerId, { content = '', msgType = 'text', mediaUrl = '' }) {
    const peer = this.userRepo.findById(peerId);
    if (!peer) {
      const err = new Error('Recipient not found.');
      err.statusCode = 404;
      throw err;
    }
    const text = String(content || '').trim();
    if (!text && !mediaUrl) {
      const err = new Error('Message cannot be empty.');
      err.statusCode = 400;
      throw err;
    }

    const message = this.messageRepo.send({
      senderId: user.id,
      receiverId: peer.id,
      content: text,
      msgType,
      mediaUrl,
    });

    eventBus.publish(EVENTS.MESSAGE_SENT, { message });
    return message;
  }

  reactToMessage(user, messageId, emoji) {
    const existing = this.messageRepo.findById(messageId);
    if (!existing) {
      const err = new Error('Message not found.');
      err.statusCode = 404;
      throw err;
    }
    if (existing.sender_id !== user.id && existing.receiver_id !== user.id) {
      const err = new Error('Not authorized to react to this message.');
      err.statusCode = 403;
      throw err;
    }
    const nextEmoji = existing.reaction === emoji ? '' : emoji;
    const updated = this.messageRepo.reactToMessage(messageId, nextEmoji);
    eventBus.publish(EVENTS.MESSAGE_REACTED, { message: updated });
    return updated;
  }

  logCall({ callerId, calleeId, callType, status, durationSeconds = 0 }) {
    const log = this.callLogRepo.create({ callerId, calleeId, callType, status });
    const finished = this.callLogRepo.finish(log.id, { status, durationSeconds });
    const icon = callType === 'video' ? '📹' : '📞';
    const label = callType === 'video' ? 'Video call' : 'Voice call';
    const mins = Math.floor(durationSeconds / 60);
    const secs = String(durationSeconds % 60).padStart(2, '0');
    const summary =
      status === 'ended' && durationSeconds > 0
        ? `${icon} ${label} · ${mins}:${secs}`
        : status === 'declined'
          ? `${icon} Declined ${label.toLowerCase()}`
          : `${icon} Missed ${label.toLowerCase()}`;

    const chatMsg = this.messageRepo.send({
      senderId: callerId,
      receiverId: calleeId,
      content: summary,
      msgType: 'call_log',
    });

    eventBus.publish(EVENTS.MESSAGE_SENT, { message: chatMsg });
    eventBus.publish(EVENTS.CALL_LOGGED, { callLog: finished });

    if (status === 'missed') {
      const caller = this.userRepo.findById(callerId);
      if (caller) {
        const notifPayload = NotificationFactory.create('call', {
          userId: calleeId,
          actorId: callerId,
          actorName: caller.full_name,
          entityId: callerId,
          extra: { callType, status: 'missed' },
        });
        if (notifPayload) {
          const saved = this.notificationRepo.create(notifPayload);
          eventBus.publish(EVENTS.NOTIFICATION_CREATED, saved);
        }
      }
    }

    return { callLog: finished, message: chatMsg };
  }
}

module.exports = SocialService;
