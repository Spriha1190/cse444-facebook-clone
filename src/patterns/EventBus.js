const { EventEmitter } = require('events');

/**
 * Observer / Publish-Subscribe Pattern:
 * Decouples business services from real-time Socket.IO broadcasts
 * and notification generation.
 */
const EVENTS = Object.freeze({
  POST_CREATED: 'post:created',
  POST_UPDATED: 'post:updated',
  POST_DELETED: 'post:deleted',
  POST_REACTED: 'post:reacted',
  COMMENT_ADDED: 'comment:added',
  STORY_CREATED: 'story:created',
  MESSAGE_SENT: 'message:sent',
  MESSAGE_REACTED: 'message:reacted',
  FRIEND_REQUESTED: 'friend:requested',
  FRIEND_ACCEPTED: 'friend:accepted',
  NOTIFICATION_CREATED: 'notification:created',
  CALL_LOGGED: 'call:logged',
  PROFILE_UPDATED: 'profile:updated',
});

class DomainEventBus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(50);
  }

  publish(eventName, payload) {
    this.emit(eventName, payload);
  }

  subscribe(eventName, handler) {
    this.on(eventName, handler);
    return () => this.off(eventName, handler);
  }
}

const eventBus = new DomainEventBus();

module.exports = {
  eventBus,
  EVENTS,
};
