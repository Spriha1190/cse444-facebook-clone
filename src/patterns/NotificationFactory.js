/**
 * Factory Method Pattern:
 * Generates consistent, structured notification payloads for each domain event.
 */
const REACTION_EMOJI = {
  like: '👍',
  love: '❤️',
  care: '🤗',
  haha: '😆',
  wow: '😮',
  sad: '😢',
  angry: '😠',
};

class NotificationFactory {
  static create(type, { userId, actorId, actorName, entityId = null, extra = {} }) {
    if (!userId || !actorId || Number(userId) === Number(actorId)) {
      return null;
    }

    let text = `${actorName} interacted with you`;
    switch (type) {
      case 'reaction': {
        const emoji = REACTION_EMOJI[extra.reactionType] || '👍';
        text = `${actorName} reacted ${emoji} to your post.`;
        break;
      }
      case 'comment':
        text = `${actorName} commented on your post: "${(extra.snippet || '').slice(0, 50)}"`;
        break;
      case 'share':
        text = `${actorName} shared your post to their timeline.`;
        break;
      case 'friend_request':
        text = `${actorName} sent you a friend request.`;
        break;
      case 'friend_accept':
        text = `${actorName} accepted your friend request.`;
        break;
      case 'call':
        text = `${actorName} ${extra.status === 'missed' ? 'missed' : 'started'} a ${extra.callType || 'voice'} call with you.`;
        break;
      default:
        text = `${actorName} sent you an update.`;
    }

    return {
      user_id: Number(userId),
      actor_id: Number(actorId),
      type,
      entity_id: entityId ? Number(entityId) : null,
      text,
    };
  }
}

module.exports = NotificationFactory;
