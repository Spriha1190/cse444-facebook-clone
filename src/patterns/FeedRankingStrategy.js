/**
 * Strategy Pattern:
 * Pluggable news-feed ranking algorithms so the FeedService can dynamically
 * reorder posts without conditional bloat.
 */

class FeedRankingStrategy {
  rank(posts, _context) {
    return posts;
  }
}

class ChronologicalFeedStrategy extends FeedRankingStrategy {
  rank(posts) {
    return [...posts].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }
}

class EngagementFeedStrategy extends FeedRankingStrategy {
  rank(posts) {
    const now = Date.now();
    const score = (post) => {
      const ageHours = Math.max(0.5, (now - new Date(post.created_at + 'Z').getTime()) / 3600000);
      const engagement =
        (post.reactionCount || 0) * 2 +
        (post.commentCount || 0) * 3.5 +
        (post.shareCount || 0) * 5 +
        (post.media_type !== 'none' ? 2 : 0);
      return (engagement + 1) / Math.pow(ageHours + 2, 1.15);
    };
    return [...posts].sort((a, b) => score(b) - score(a));
  }
}

class FriendsFirstFeedStrategy extends FeedRankingStrategy {
  rank(posts, { viewerId, friendIds = new Set() } = {}) {
    const tier = (post) => {
      if (post.user_id === viewerId) return 2;
      if (friendIds.has(post.user_id)) return 2;
      return 1;
    };
    return [...posts].sort((a, b) => {
      const diff = tier(b) - tier(a);
      if (diff !== 0) return diff;
      return new Date(b.created_at) - new Date(a.created_at);
    });
  }
}

class FeedRankingContext {
  constructor() {
    this.strategies = {
      recent: new ChronologicalFeedStrategy(),
      top: new EngagementFeedStrategy(),
      friends: new FriendsFirstFeedStrategy(),
    };
  }

  rankPosts(posts, strategyKey = 'recent', context = {}) {
    const strategy = this.strategies[strategyKey] || this.strategies.recent;
    return strategy.rank(posts, context);
  }
}

module.exports = {
  FeedRankingStrategy,
  ChronologicalFeedStrategy,
  EngagementFeedStrategy,
  FriendsFirstFeedStrategy,
  FeedRankingContext,
};
