/**
 * Facade Pattern:
 * Unified client-side REST & multipart file-upload facade with per-tab session isolation
 * (so two demo profiles can run side-by-side in two tabs for live chat & calling!).
 */
window.ApiClient = (() => {
  const TAB_KEY = 'fb_tab_token';
  const LAST_KEY = 'fb_last_token';

  function getToken() {
    let tabTok = null;
    try {
      tabTok = sessionStorage.getItem(TAB_KEY);
      if (!tabTok) {
        // Only inherit last token if URL didn't explicitly request fresh demo/login
        const params = new URLSearchParams(window.location.search);
        if (!params.get('demo') && !params.get('fresh')) {
          tabTok = localStorage.getItem(LAST_KEY);
          if (tabTok) sessionStorage.setItem(TAB_KEY, tabTok);
        }
      }
    } catch (_) {}
    return tabTok;
  }

  function setToken(token, { persistGlobal = true } = {}) {
    try {
      sessionStorage.setItem(TAB_KEY, token);
      if (persistGlobal) {
        localStorage.setItem(LAST_KEY, token);
      }
    } catch (_) {}
  }

  function clearToken() {
    try {
      sessionStorage.removeItem(TAB_KEY);
      localStorage.removeItem(LAST_KEY);
    } catch (_) {}
  }

  async function request(url, { method = 'GET', body = null, isForm = false, signal = undefined } = {}) {
    const headers = {};
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (body && !isForm) headers['Content-Type'] = 'application/json';

    const res = await fetch(url, {
      method,
      headers,
      cache: 'no-store',
      signal,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  return {
    getToken,
    setToken,
    clearToken,

    // Single-shot fast bootstrap
    bootstrap: (sort = 'recent') => request(`/api/bootstrap?sort=${encodeURIComponent(sort)}`),

    // Auth
    getDemoAccounts: () => request('/api/auth/demo-accounts'),
    login: (email, password) => request('/api/auth/login', { method: 'POST', body: { email, password } }),
    demoLogin: (payload) => request('/api/auth/demo-login', { method: 'POST', body: payload }),
    register: (payload) => request('/api/auth/register', { method: 'POST', body: payload }),
    me: () => request('/api/auth/me'),
    logout: () => request('/api/auth/logout', { method: 'POST' }),

    // Users & Profiles
    searchGlobal: (q) => request(`/api/users/search?q=${encodeURIComponent(q)}`),
    getProfile: (id) => request(`/api/users/${id}`),
    updateProfile: (fields) => request('/api/users/profile', { method: 'PUT', body: fields }),
    uploadAvatar: (formData) => request('/api/users/avatar', { method: 'POST', body: formData, isForm: true }),
    uploadCover: (formData) => request('/api/users/cover', { method: 'POST', body: formData, isForm: true }),

    // Posts
    getPosts: ({ sort = 'recent', filter = 'all', userId = '', search = '' } = {}) => {
      const qs = new URLSearchParams();
      if (sort) qs.set('sort', sort);
      if (filter) qs.set('filter', filter);
      if (userId) qs.set('userId', userId);
      if (search) qs.set('search', search);
      return request(`/api/posts?${qs.toString()}`);
    },
    createPost: (formData) => request('/api/posts', { method: 'POST', body: formData, isForm: true }),
    updatePost: (id, body) => request(`/api/posts/${id}`, { method: 'PUT', body }),
    deletePost: (id) => request(`/api/posts/${id}`, { method: 'DELETE' }),
    sharePost: (id, body) => request(`/api/posts/${id}/share`, { method: 'POST', body }),
    reactPost: (id, reactionType) => request(`/api/posts/${id}/react`, { method: 'POST', body: { reactionType } }),
    addComment: (postId, content, parentCommentId = null) =>
      request(`/api/posts/${postId}/comments`, { method: 'POST', body: { content, parentCommentId } }),
    deleteComment: (commentId) => request(`/api/posts/comments/${commentId}`, { method: 'DELETE' }),
    toggleCommentLike: (commentId) => request(`/api/posts/comments/${commentId}/like`, { method: 'POST' }),
    toggleSavePost: (postId) => request(`/api/posts/${postId}/save`, { method: 'POST' }),

    // Stories
    getStories: () => request('/api/stories'),
    createStory: (formData) => request('/api/stories', { method: 'POST', body: formData, isForm: true }),
    viewStory: (id) => request(`/api/stories/${id}/view`, { method: 'POST' }),
    deleteStory: (id) => request(`/api/stories/${id}`, { method: 'DELETE' }),

    // Friends
    getFriendsData: () => request('/api/friends'),
    sendFriendRequest: (userId) => request(`/api/friends/request/${userId}`, { method: 'POST' }),
    acceptFriendRequest: (userId) => request(`/api/friends/accept/${userId}`, { method: 'POST' }),
    removeFriend: (userId) => request(`/api/friends/${userId}`, { method: 'DELETE' }),

    // Messages & Calls
    getConversations: () => request('/api/messages/conversations'),
    getMessages: (peerId, opts = {}) => request(`/api/messages/${peerId}`, opts),
    sendMessage: (peerId, formData) => request(`/api/messages/${peerId}`, { method: 'POST', body: formData, isForm: true }),
    reactMessage: (messageId, emoji) => request(`/api/messages/${messageId}/react`, { method: 'POST', body: { emoji } }),
    getCallHistory: () => request('/api/messages/calls/history'),
    logCall: (payload) => request('/api/messages/calls/log', { method: 'POST', body: payload }),

    // Notifications & System
    getNotifications: () => request('/api/notifications'),
    markNotifRead: (id) => request(`/api/notifications/${id}/read`, { method: 'POST' }),
    markAllNotifsRead: () => request('/api/notifications/read-all', { method: 'POST' }),
    getArchitectureInfo: () => request('/api/system/architecture'),
  };
})();
