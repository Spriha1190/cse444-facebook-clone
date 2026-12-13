/**
 * CSE444 Facebook Clone — Main SPA Controller
 * Coordinates Auth, News Feed (Strategy Pattern), Stories, Profile (Avatar/Cover Upload),
 * Friends, Watch Videos, Saved, Real-Time Floating Messenger & Full Messenger,
 * Emoji Pickers, Voice Notes, and WebRTC Voice/Video Calls.
 */
(() => {
  const {
    REACTIONS,
    REACTION_MAP,
    FEELINGS,
    escapeHtml,
    safeFormatText,
    isEmojiOnly,
    timeAgo,
    showToast,
    renderEmojiPicker,
    initDialogEnhancements,
    initFormValidationA11y,
    initThemeController,
    SoundFX,
  } = window.FBUtils;

  const state = {
    user: null,
    socket: null,
    view: 'home', // home | profile | friends | watch | saved | messenger
    profileUserId: null,
    profileTab: 'posts',
    profileData: null,
    feedSort: 'recent', // recent | top | friends
    posts: [],
    stories: [],
    friendsData: { friends: [], incoming: [], outgoing: [], suggestions: [], allContacts: [] },
    onlineUserIds: new Set(),
    conversations: [],
    contacts: [],
    notifications: [],
    unreadNotifs: 0,
    unreadMessages: 0,
    openChats: [], // [{ peer, messages, minimized, emojiOpen, typing, mediaRecorder }]
    activeMessengerPeerId: null,
    activeMessengerMessages: [],
    activeMessengerEmojiOpen: false,
    callHistory: [],
    selectedPostFile: null,
    selectedPostBg: '',
    selectedPostFeeling: '',
    selectedStoryFile: null,
    selectedStoryBg: 'linear-gradient(135deg,#1877f2,#7b2ff7)',
    selectedMediaUploadFile: null,
    demoAccounts: [],
    typingTimers: new Map(),
    realtimeMode: 'socket.io',
    pollTimer: null,
    pollAbort: null,
  };

  // ==================== BOOTSTRAP ====================
  async function boot() {
    initDialogEnhancements();
    initFormValidationA11y();
    initThemeController();
    populateDobSelects();
    bindAuthHandlers();
    bindTopbarHandlers();
    bindModalHandlers();
    bindGlobalDelegation();

    // Check if URL requests direct demo account (used by "Open 2nd Demo Window")
    const params = new URLSearchParams(window.location.search);
    const autoDemoEmail = params.get('demo');
    if (autoDemoEmail) {
      try {
        const res = await ApiClient.demoLogin({ email: autoDemoEmail });
        ApiClient.setToken(res.token, { persistGlobal: false });
        window.history.replaceState({}, '', '/');
        await enterApp(res.user);
        showToast(`Signed in as ${res.user.full_name} (2nd Demo Window)`);
        return;
      } catch (_) {}
    }

    const token = ApiClient.getToken();
    if (token) {
      try {
        await enterApp(null);
        return;
      } catch (_) {
        ApiClient.clearToken();
      }
    }

    await showAuthView();
  }

  function populateDobSelects() {
    const daySel = document.getElementById('su-day');
    const monthSel = document.getElementById('su-month');
    const yearSel = document.getElementById('su-year');
    if (!daySel) return;
    for (let d = 1; d <= 31; d++) {
      daySel.innerHTML += `<option value="${String(d).padStart(2, '0')}" ${d === 15 ? 'selected' : ''}>${d}</option>`;
    }
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    months.forEach((m, i) => {
      monthSel.innerHTML += `<option value="${String(i + 1).padStart(2, '0')}" ${i === 3 ? 'selected' : ''}>${m}</option>`;
    });
    const curYear = new Date().getFullYear();
    for (let y = curYear - 13; y >= 1950; y--) {
      yearSel.innerHTML += `<option value="${y}" ${y === 2003 ? 'selected' : ''}>${y}</option>`;
    }
  }

  // ==================== AUTH VIEW ====================
  async function showAuthView() {
    document.getElementById('app-view').hidden = true;
    document.getElementById('auth-view').hidden = false;
    if (state.socket) {
      state.socket.disconnect();
      state.socket = null;
    }
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
    if (state.pollAbort) {
      state.pollAbort.abort();
      state.pollAbort = null;
    }

    try {
      const { accounts } = await ApiClient.getDemoAccounts();
      state.demoAccounts = accounts || [];
      renderDemoAccountCards();
    } catch (_) {}
  }

  function renderDemoAccountCards() {
    const grid = document.getElementById('demo-accounts-grid');
    if (!grid) return;
    const cardsHtml = state.demoAccounts
      .map(
        (acc, idx) => `
      <button type="button" class="demo-profile-card" data-demo-login-id="${acc.id}" data-demo-login-email="${escapeHtml(acc.email)}" title="Click to sign in instantly as ${escapeHtml(acc.full_name)}">
        <div class="demo-card-img-wrap">
          <img src="${escapeHtml(acc.avatar_url)}" alt="${escapeHtml(acc.full_name)}">
          <span class="demo-badge-tag">Demo ${idx + 1}</span>
        </div>
        <div class="demo-card-name">${escapeHtml(acc.full_name)}</div>
      </button>
    `
      )
      .join('');

    grid.innerHTML =
      cardsHtml +
      `
      <button type="button" class="demo-profile-card add-account-card" id="add-account-card-btn">
        <div class="demo-card-img-wrap">
          <div class="add-plus-circle">+</div>
        </div>
        <div class="demo-card-name">Add Account</div>
      </button>
    `;

    grid.querySelectorAll('[data-demo-login-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        grid.querySelectorAll('[data-demo-login-id]').forEach((b) => (b.disabled = true));
        try {
          ApiClient.clearToken();
          const res = await ApiClient.demoLogin({
            email: btn.dataset.demoLoginEmail,
            userId: Number(btn.dataset.demoLoginId),
          });
          ApiClient.setToken(res.token);
          await enterApp(res.user);
          showToast(`Welcome back, ${res.user.first_name}!`);
        } catch (err) {
          showToast(err.message);
          grid.querySelectorAll('[data-demo-login-id]').forEach((b) => (b.disabled = false));
        }
      });
    });

    document.getElementById('add-account-card-btn')?.addEventListener('click', () => {
      document.getElementById('signup-dialog').showModal();
    });
  }

  function bindAuthHandlers() {
    const loginForm = document.getElementById('login-form');
    const loginErr = document.getElementById('login-server-error');

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      loginErr.hidden = true;
      if (!loginForm.checkValidity()) {
        loginForm.reportValidity();
        return;
      }
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      const submitBtn = document.getElementById('login-submit-btn');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Logging in...';
      try {
        const res = await ApiClient.login(email, password);
        ApiClient.setToken(res.token);
        loginForm.reset();
        await enterApp(res.user);
        showToast(`Signed in as ${res.user.full_name}`);
      } catch (err) {
        loginErr.textContent = err.message;
        loginErr.hidden = false;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Log in';
      }
    });

    document.getElementById('open-signup-btn').addEventListener('click', () => {
      document.getElementById('signup-server-error').hidden = true;
      document.getElementById('signup-dialog').showModal();
    });

    document.getElementById('open-forgot-btn').addEventListener('click', () => {
      document.getElementById('forgot-dialog').showModal();
    });

    const signupForm = document.getElementById('signup-form');
    const signupErr = document.getElementById('signup-server-error');
    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      signupErr.hidden = true;
      if (!signupForm.checkValidity()) {
        signupForm.reportValidity();
        return;
      }
      const dob = `${document.getElementById('su-year').value}-${document.getElementById('su-month').value}-${document.getElementById('su-day').value}`;
      const gender = signupForm.querySelector('input[name="gender"]:checked')?.value || 'Custom';
      const btn = document.getElementById('signup-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Creating account...';
      try {
        const res = await ApiClient.register({
          firstName: document.getElementById('su-first').value.trim(),
          lastName: document.getElementById('su-last').value.trim(),
          email: document.getElementById('su-email').value.trim(),
          password: document.getElementById('su-password').value,
          dob,
          gender,
        });
        ApiClient.setToken(res.token);
        signupForm.reset();
        document.getElementById('signup-dialog').close('created');
        await enterApp(res.user);
        showToast(`Account created! Welcome to Facebook, ${res.user.first_name}! 🎉`);
      } catch (err) {
        signupErr.textContent = err.message;
        signupErr.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Sign Up';
      }
    });
  }

  function resetSessionState() {
    state.profileUserId = null;
    state.profileTab = 'posts';
    state.profileData = null;
    state.posts = [];
    state.stories = [];
    state.friendsData = { friends: [], incoming: [], outgoing: [], suggestions: [], allContacts: [] };
    state.onlineUserIds = new Set();
    state.conversations = [];
    state.contacts = [];
    state.notifications = [];
    state.unreadNotifs = 0;
    state.unreadMessages = 0;
    state.openChats = [];
    state.activeMessengerPeerId = null;
    state.activeMessengerMessages = [];
    state.callHistory = [];
    const dock = document.getElementById('chat-dock');
    if (dock) dock.innerHTML = '';
  }

  // ==================== ENTER APP & REAL-TIME SOCKET ====================
  async function enterApp(user) {
    resetSessionState();
    state.view = 'home';

    // Single fast /api/bootstrap call replaces 8 parallel requests (huge speedup on Vercel!)
    const bootData = await ApiClient.bootstrap(state.feedSort);
    state.user = bootData.user || user;
    if (!state.user) throw new Error('Unable to load account session.');

    document.getElementById('auth-view').hidden = true;
    document.getElementById('app-view').hidden = false;
    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.view === 'home');
    });

    state.posts = bootData.posts || [];
    state.stories = bootData.stories || [];
    state.friendsData = bootData.friendsData || state.friendsData;
    (state.friendsData.onlineUserIds || []).forEach((id) => state.onlineUserIds.add(Number(id)));
    state.conversations = bootData.conversations || [];
    state.contacts = bootData.contacts || [];
    state.notifications = bootData.notifications || [];
    state.unreadNotifs = bootData.unreadNotifs || 0;
    state.unreadMessages = bootData.unreadMessages || 0;

    syncUserChrome();
    updateBadges();
    renderHomeView();

    await initRealtimeTransport(bootData.realtime || 'socket.io');
  }

  function loadScriptOnce(src) {
    return new Promise((resolve) => {
      if (typeof window.io === 'function') return resolve(true);
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  }

  async function initRealtimeTransport(mode = 'socket.io') {
    state.realtimeMode = mode;

    if (mode === 'socket.io') {
      const ok = await loadScriptOnce('/socket.io/socket.io.js');
      if (ok && typeof window.io === 'function') {
        connectSocket();
        return;
      }
    }

    // Serverless HTTP-polling fallback (Vercel)
    state.realtimeMode = 'http-polling';
    WebRTCFacade.init(null, state.user);
    startPollingLoop();
  }

  function startPollingLoop() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    if (state.pollAbort) state.pollAbort.abort();
    state.pollAbort = new AbortController();

    state.pollTimer = setInterval(async () => {
      if (!state.user || !ApiClient.getToken() || document.hidden) return;
      const signal = state.pollAbort?.signal;
      try {
        // Lightweight polling: only refresh open chats when actually open
        for (const win of state.openChats) {
          if (!win.minimized && state.user && ApiClient.getToken()) {
            const res = await ApiClient.getMessages(win.peer.id, { signal }).catch(() => null);
            if (res && state.user && res.messages.length !== win.messages.length) {
              win.messages = res.messages;
              renderChatDock();
            }
          }
        }
        if (state.view === 'messenger' && state.activeMessengerPeerId && state.user && ApiClient.getToken()) {
          const res = await ApiClient.getMessages(state.activeMessengerPeerId, { signal }).catch(() => null);
          if (res && state.user && res.messages.length !== state.activeMessengerMessages.length) {
            state.activeMessengerMessages = res.messages;
            renderFullMessengerMessages();
          }
        }
      } catch (_) {}
    }, 4500);
  }

  function syncUserChrome() {
    if (!state.user) return;
    document.getElementById('topbar-avatar').src = state.user.avatar_url;
    document.getElementById('acct-menu-avatar').src = state.user.avatar_url;
    document.getElementById('acct-menu-name').textContent = state.user.full_name;
    document.getElementById('composer-avatar').src = state.user.avatar_url;
    document.getElementById('composer-name').textContent = state.user.full_name;
  }

  function connectSocket() {
    if (state.socket) state.socket.disconnect();
    const token = ApiClient.getToken();
    const socket = io({ auth: { token } });
    state.socket = socket;

    WebRTCFacade.init(socket, state.user);

    socket.on('presence:update', ({ onlineUserIds }) => {
      state.onlineUserIds = new Set((onlineUserIds || []).map(Number));
      updatePresenceUI();
    });

    socket.on('feed:post_created', () => {
      if (state.view === 'home' || state.view === 'watch' || state.view === 'profile') {
        refreshCurrentPostsOnly();
      }
    });

    socket.on('feed:post_deleted', ({ postId }) => {
      state.posts = state.posts.filter((p) => p.id !== Number(postId));
      document.querySelector(`[data-post-card="${postId}"]`)?.remove();
    });

    socket.on('feed:post_reacted', ({ postId }) => {
      if (state.posts.some((p) => p.id === Number(postId))) {
        refreshCurrentPostsOnly();
      }
    });

    socket.on('feed:comment_added', ({ postId }) => {
      if (state.posts.some((p) => p.id === Number(postId))) {
        refreshCurrentPostsOnly();
      }
    });

    socket.on('chat:message', ({ message }) => {
      const peerId = message.sender_id === state.user.id ? message.receiver_id : message.sender_id;
      const isIncoming = message.sender_id !== state.user.id;

      // Update floating chat popup if open
      const openWin = state.openChats.find((c) => c.peer.id === peerId);
      if (openWin) {
        if (!openWin.messages.some((m) => m.id === message.id)) {
          openWin.messages.push(message);
        }
        renderChatDock();
        if (isIncoming && !openWin.minimized) {
          socket.emit('chat:mark_read', { peerId });
        }
      } else if (isIncoming && state.view !== 'messenger') {
        // Auto-pop Messenger chat bubble on incoming message just like real Facebook!
        openFloatingChat(peerId, true);
      }

      // Update full Messenger if viewing this peer
      if (state.view === 'messenger' && state.activeMessengerPeerId === peerId) {
        if (!state.activeMessengerMessages.some((m) => m.id === message.id)) {
          state.activeMessengerMessages.push(message);
        }
        renderFullMessengerMessages();
        if (isIncoming) socket.emit('chat:mark_read', { peerId });
      }

      if (isIncoming) {
        SoundFX.playMessageChime();
      }
      refreshConversations();
    });

    socket.on('chat:message_reacted', ({ message }) => {
      const peerId = message.sender_id === state.user.id ? message.receiver_id : message.sender_id;
      const openWin = state.openChats.find((c) => c.peer.id === peerId);
      if (openWin) {
        openWin.messages = openWin.messages.map((m) => (m.id === message.id ? message : m));
        renderChatDock();
      }
      if (state.view === 'messenger' && state.activeMessengerPeerId === peerId) {
        state.activeMessengerMessages = state.activeMessengerMessages.map((m) =>
          m.id === message.id ? message : m
        );
        renderFullMessengerMessages();
      }
    });

    socket.on('chat:typing', ({ fromUserId, fromName, isTyping }) => {
      const openWin = state.openChats.find((c) => c.peer.id === Number(fromUserId));
      if (openWin) {
        openWin.typing = isTyping ? `${fromName.split(' ')[0]} is typing...` : '';
        const el = document.querySelector(`[data-chat-typing="${fromUserId}"]`);
        if (el) {
          el.textContent = openWin.typing;
          el.hidden = !openWin.typing;
        }
      }
      if (state.view === 'messenger' && state.activeMessengerPeerId === Number(fromUserId)) {
        const el = document.getElementById('full-msg-typing');
        if (el) {
          el.textContent = isTyping ? `${fromName.split(' ')[0]} is typing...` : '';
          el.hidden = !isTyping;
        }
      }
    });

    socket.on('chat:read', ({ byUserId }) => {
      const openWin = state.openChats.find((c) => c.peer.id === Number(byUserId));
      if (openWin) {
        openWin.messages.forEach((m) => {
          if (m.sender_id === state.user.id) m.is_read = true;
        });
        renderChatDock();
      }
    });

    socket.on('notification:new', ({ notification }) => {
      state.notifications.unshift(notification);
      state.unreadNotifs += 1;
      updateBadges();
      showToast(`🔔 ${notification.text}`);
    });

    socket.on('friends:updated', () => {
      refreshFriends().then(() => {
        if (state.view === 'friends') renderFriendsView();
        if (state.view === 'home') renderRightSidebar();
      });
    });
  }

  function updatePresenceUI() {
    document.querySelectorAll('[data-presence-user]').forEach((dot) => {
      const uid = Number(dot.dataset.presenceUser);
      dot.hidden = !state.onlineUserIds.has(uid);
    });
  }

  function updateBadges() {
    const notifBadge = document.getElementById('top-notif-badge');
    const msgBadge = document.getElementById('top-msg-badge');
    const navMsgBadge = document.getElementById('nav-messenger-badge');
    const navFriendsBadge = document.getElementById('nav-friends-badge');

    const pendingCount = state.friendsData.incoming?.length || 0;

    setBadge(notifBadge, state.unreadNotifs);
    setBadge(msgBadge, state.unreadMessages);
    setBadge(navMsgBadge, state.unreadMessages);
    setBadge(navFriendsBadge, pendingCount);
  }

  function setBadge(el, count) {
    if (!el) return;
    if (count > 0) {
      el.textContent = count > 99 ? '99+' : String(count);
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  }

  // ==================== DATA REFRESHERS ====================
  async function refreshFriends() {
    try {
      const data = await ApiClient.getFriendsData();
      state.friendsData = data;
      (data.onlineUserIds || []).forEach((id) => state.onlineUserIds.add(Number(id)));
      updateBadges();
    } catch (_) {}
  }

  async function refreshConversations() {
    try {
      const data = await ApiClient.getConversations();
      state.conversations = data.conversations || [];
      state.contacts = data.contacts || [];
      state.unreadMessages = data.unreadTotal || 0;
      updateBadges();
    } catch (_) {}
  }

  async function refreshNotifications() {
    try {
      const data = await ApiClient.getNotifications();
      state.notifications = data.notifications || [];
      state.unreadNotifs = data.unreadCount || 0;
      updateBadges();
    } catch (_) {}
  }

  async function refreshStories() {
    try {
      const data = await ApiClient.getStories();
      state.stories = data.stories || [];
    } catch (_) {}
  }

  async function refreshCurrentPostsOnly() {
    try {
      if (state.view === 'home') {
        const res = await ApiClient.getPosts({ sort: state.feedSort });
        state.posts = res.posts || [];
        const feedEl = document.getElementById('home-feed-stream');
        if (feedEl) feedEl.innerHTML = renderPostsList(state.posts);
      } else if (state.view === 'watch') {
        const res = await ApiClient.getPosts({ filter: 'video' });
        state.posts = res.posts || [];
        const watchEl = document.getElementById('watch-feed-stream');
        if (watchEl) watchEl.innerHTML = renderWatchStream();
      } else if (state.view === 'saved') {
        const res = await ApiClient.getPosts({ filter: 'saved' });
        state.posts = res.posts || [];
        const savedEl = document.getElementById('saved-feed-stream');
        if (savedEl) savedEl.innerHTML = renderSavedStream();
      } else if (state.view === 'profile' && state.profileTab === 'posts') {
        const res = await ApiClient.getPosts({ userId: state.profileUserId });
        state.posts = res.posts || [];
        const profFeed = document.getElementById('profile-feed-stream');
        if (profFeed) profFeed.innerHTML = renderPostsList(state.posts);
      }
    } catch (_) {}
  }

  // ==================== NAVIGATION & VIEWS ====================
  async function loadView(viewName, options = {}) {
    closeAllHeaderPopovers();
    state.view = viewName;

    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.view === viewName);
    });

    try {
      if (viewName === 'home') {
        const bootData = await ApiClient.bootstrap(state.feedSort);
        state.posts = bootData.posts || [];
        state.stories = bootData.stories || [];
        state.friendsData = bootData.friendsData || state.friendsData;
        state.conversations = bootData.conversations || state.conversations;
        state.contacts = bootData.contacts || state.contacts;
        state.unreadNotifs = bootData.unreadNotifs ?? state.unreadNotifs;
        state.unreadMessages = bootData.unreadMessages ?? state.unreadMessages;
        updateBadges();
        renderHomeView();
      } else if (viewName === 'profile') {
        state.profileUserId = Number(options.userId || state.user.id);
        state.profileTab = options.tab || 'posts';
        const [profRes, postsRes] = await Promise.all([
          ApiClient.getProfile(state.profileUserId),
          ApiClient.getPosts({ userId: state.profileUserId }),
        ]);
        state.profileData = profRes;
        state.posts = postsRes.posts || [];
        renderProfileView();
      } else if (viewName === 'friends') {
        await refreshFriends();
        renderFriendsView();
      } else if (viewName === 'watch') {
        const res = await ApiClient.getPosts({ filter: 'video' });
        state.posts = res.posts || [];
        renderWatchView();
      } else if (viewName === 'saved') {
        const res = await ApiClient.getPosts({ filter: 'saved' });
        state.posts = res.posts || [];
        renderSavedView();
      } else if (viewName === 'messenger') {
        const [convData, callRes] = await Promise.all([
          ApiClient.getConversations(),
          ApiClient.getCallHistory().catch(() => ({ calls: [] })),
        ]);
        state.conversations = convData.conversations || [];
        state.contacts = convData.contacts || [];
        state.unreadMessages = convData.unreadTotal || 0;
        state.callHistory = callRes.calls || [];
        updateBadges();
        if (options.peerId) {
          state.activeMessengerPeerId = Number(options.peerId);
        } else if (!state.activeMessengerPeerId) {
          state.activeMessengerPeerId =
            state.conversations[0]?.peer.id || state.contacts[0]?.id || null;
        }
        if (state.activeMessengerPeerId) {
          const msgRes = await ApiClient.getMessages(state.activeMessengerPeerId).catch(() => ({ messages: [] }));
          state.activeMessengerMessages = msgRes.messages || [];
        }
        renderFullMessengerView();
      }
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch (err) {
      if (err.status === 401) {
        ApiClient.clearToken();
        resetSessionState();
        state.user = null;
        await showAuthView();
        showToast('Session expired. Please sign in again.');
      } else {
        showToast(err.message || 'Could not load view. Please try again.');
      }
    }
  }

  // ==================== HOME VIEW ====================
  function renderHomeView() {
    const ws = document.getElementById('main-workspace');
    ws.innerHTML = `
      <div class="home-layout">
        <aside class="sidebar-left" aria-label="Shortcuts">
          <button type="button" class="sidebar-nav-item" data-goto-profile="${state.user.id}">
            <img class="sidebar-avatar" src="${escapeHtml(state.user.avatar_url)}" alt="">
            <span>${escapeHtml(state.user.full_name)}</span>
          </button>
          <button type="button" class="sidebar-nav-item" data-goto-view="friends">
            <span class="sidebar-icon-badge" style="background:#e7f3ff;color:#1877f2">👥</span>
            <span>Friends</span>
          </button>
          <button type="button" class="sidebar-nav-item" data-goto-view="messenger">
            <span class="sidebar-icon-badge" style="background:#f3e8ff;color:#9333ea">💬</span>
            <span>Messenger</span>
          </button>
          <button type="button" class="sidebar-nav-item" data-goto-view="watch">
            <span class="sidebar-icon-badge" style="background:#fee2e2;color:#dc2626">🎬</span>
            <span>Video (Watch)</span>
          </button>
          <button type="button" class="sidebar-nav-item" data-goto-view="saved">
            <span class="sidebar-icon-badge" style="background:#fef3c7;color:#d97706">🔖</span>
            <span>Saved Posts</span>
          </button>

          <hr class="popover-hr">
          <div class="sidebar-section-title">CSE444 Project Tools</div>

          <button type="button" class="sidebar-nav-item" id="left-arch-btn">
            <span class="sidebar-icon-badge" style="background:#dcfce7;color:#15803d">🏗️</span>
            <span>Design Patterns Inspector</span>
          </button>
          <button type="button" class="sidebar-nav-item" id="left-second-demo-btn">
            <span class="sidebar-icon-badge" style="background:#e0f2fe;color:#0284c7">📲</span>
            <span>Open 2nd Demo Window</span>
          </button>

          <div class="sidebar-card" style="margin-top:12px;font-size:12.5px;color:var(--text-secondary)">
            <strong style="color:var(--text-primary);display:block;margin-bottom:4px">💡 Live Chat &amp; Call Demo Tip</strong>
            Click <em>Open 2nd Demo Window</em> to sign into the 2nd profile in a new tab and test real-time chat, emoji, voice &amp; video calls!
          </div>
        </aside>

        <section class="feed-center" aria-label="News Feed">
          ${renderStoriesStrip()}
          ${renderComposerCard()}
          <div class="card strategy-bar" aria-label="Feed ranking strategy">
            <span class="strategy-label">⚙️ Feed Ranking (Strategy Pattern):</span>
            <div class="strategy-pills">
              <button type="button" class="strategy-pill ${state.feedSort === 'recent' ? 'active' : ''}" data-sort="recent">Most Recent</button>
              <button type="button" class="strategy-pill ${state.feedSort === 'top' ? 'active' : ''}" data-sort="top">Top Posts</button>
              <button type="button" class="strategy-pill ${state.feedSort === 'friends' ? 'active' : ''}" data-sort="friends">Friends First</button>
            </div>
          </div>
          <div id="home-feed-stream">${renderPostsList(state.posts)}</div>
        </section>

        <aside class="sidebar-right" id="home-right-sidebar" aria-label="Contacts and Friend Requests"></aside>
      </div>
    `;

    renderRightSidebar();

    document.getElementById('left-arch-btn')?.addEventListener('click', openArchitectureModal);
    document.getElementById('left-second-demo-btn')?.addEventListener('click', openSecondDemoWindow);
  }

  function renderStoriesStrip() {
    const storyCards = state.stories
      .map((s) => {
        const mediaHtml =
          s.media_type === 'image' && s.media_url
            ? `<img class="story-card-bg" src="${escapeHtml(s.media_url)}" alt="${escapeHtml(s.author_name)}'s story">`
            : s.media_type === 'video' && s.media_url
              ? `<video class="story-card-bg" src="${escapeHtml(s.media_url)}" muted playsinline></video>`
              : `<div class="story-text-bg" style="background:${escapeHtml(s.bg_color || 'linear-gradient(135deg,#1877f2,#7b2ff7)')}">${escapeHtml(s.caption)}</div>`;

        return `
          <button type="button" class="story-card" data-open-story="${s.id}">
            ${mediaHtml}
            <div class="story-author-ring ${s.viewed_by_me ? 'viewed' : ''}">
              <img src="${escapeHtml(s.author_avatar)}" alt="">
            </div>
            <div class="story-author-label">${escapeHtml(s.author_name)}</div>
          </button>
        `;
      })
      .join('');

    return `
      <div class="stories-strip" aria-label="Stories">
        <button type="button" class="story-card create-story-card" data-open-create-story="1">
          <div class="create-story-top">
            <img src="${escapeHtml(state.user.avatar_url)}" alt="Create story">
          </div>
          <div class="create-story-bottom">
            <span class="create-story-plus">+</span>
            Create story
          </div>
        </button>
        ${storyCards}
      </div>
    `;
  }

  function renderComposerCard() {
    return `
      <div class="card composer-card">
        <div class="composer-top">
          <img src="${escapeHtml(state.user.avatar_url)}" alt="" data-goto-profile="${state.user.id}" style="cursor:pointer">
          <button type="button" class="composer-trigger-btn" data-open-composer="text">
            What's on your mind, ${escapeHtml(state.user.first_name)}?
          </button>
        </div>
        <div class="composer-actions">
          <button type="button" class="composer-action-btn" data-open-composer="video">
            <span style="font-size:19px">🎬</span> Video
          </button>
          <button type="button" class="composer-action-btn" data-open-composer="media">
            <span style="font-size:19px">🖼️</span> Photo/video
          </button>
          <button type="button" class="composer-action-btn" data-open-composer="feeling">
            <span style="font-size:19px">😊</span> Feeling/activity
          </button>
        </div>
      </div>
    `;
  }

  function renderRightSidebar() {
    const el = document.getElementById('home-right-sidebar');
    if (!el) return;

    const incoming = state.friendsData.incoming || [];
    const contacts = state.friendsData.allContacts || state.contacts || [];

    const reqHtml = incoming.length
      ? `
        <div class="sidebar-section-title">
          <span>Friend requests</span>
          <button type="button" class="link-btn" data-goto-view="friends">See all</button>
        </div>
        ${incoming
          .slice(0, 2)
          .map(
            (u) => `
          <div class="sidebar-card">
            <div style="display:flex;gap:10px;align-items:center;margin-bottom:10px">
              <img src="${escapeHtml(u.avatar_url)}" alt="" style="width:46px;height:46px;border-radius:50%;object-fit:cover;object-position:center 20%;cursor:pointer" data-goto-profile="${u.id}">
              <div>
                <strong style="cursor:pointer" data-goto-profile="${u.id}">${escapeHtml(u.full_name)}</strong>
                <div style="font-size:12px;color:var(--text-secondary)">Wants to be friends</div>
              </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <button type="button" class="btn-fb-primary" style="padding:7px" data-accept-friend="${u.id}">Confirm</button>
              <button type="button" class="btn-secondary" style="padding:7px" data-remove-friend="${u.id}">Delete</button>
            </div>
          </div>
        `
          )
          .join('')}
        <hr class="popover-hr">
      `
      : '';

    const contactsHtml = contacts
      .map((c) => {
        const online = state.onlineUserIds.has(Number(c.id)) || c.isOnline;
        return `
          <div class="contact-row">
            <button type="button" class="contact-main-btn" data-open-chat="${c.id}">
              <span class="avatar-presence-wrap">
                <img src="${escapeHtml(c.avatar_url)}" alt="">
                <span class="online-dot" data-presence-user="${c.id}" ${online ? '' : 'hidden'}></span>
              </span>
              <span class="contact-name">${escapeHtml(c.full_name)}</span>
            </button>
            <div class="contact-quick-actions">
              <button type="button" class="mini-icon-btn" data-call-voice="${c.id}" title="Voice call ${escapeHtml(c.full_name)}">📞</button>
              <button type="button" class="mini-icon-btn" data-call-video="${c.id}" title="Video call ${escapeHtml(c.full_name)}">📹</button>
            </div>
          </div>
        `;
      })
      .join('');

    el.innerHTML = `
      ${reqHtml}
      <div class="sidebar-section-title">
        <span>Contacts</span>
        <span style="font-size:12px;font-weight:500">${contacts.length} users</span>
      </div>
      <div>${contactsHtml}</div>
    `;
  }

  // ==================== POST CARD RENDERER ====================
  function renderPostsList(posts) {
    if (!posts || !posts.length) {
      return `
        <div class="empty-state-card">
          <div class="empty-emoji">📝</div>
          <h2>No posts yet</h2>
          <p>Be the first to share a status, photo, or video!</p>
          <button type="button" class="btn-fb-primary" data-open-composer="text">Create Post</button>
        </div>
      `;
    }
    return posts.map(renderPostCard).join('');
  }

  function renderPostCard(post) {
    const isOwner = Number(post.user_id) === Number(state.user.id);
    const privacyIcon = post.privacy === 'only_me' ? '🔒' : post.privacy === 'friends' ? '👥' : '🌐';
    const viewerReact = post.viewerReaction ? REACTION_MAP[post.viewerReaction] : null;

    // Top 3 reaction emojis used
    const topReacts = Object.entries(post.reactionCounts || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k]) => REACTION_MAP[k]?.emoji || '👍')
      .join('');

    let bodyHtml = '';
    if (post.background_style && post.media_type === 'none' && !post.shared_post) {
      bodyHtml = `<div class="post-colored-stage" style="background:${escapeHtml(post.background_style)}">${escapeHtml(post.content)}</div>`;
    } else {
      if (post.content) {
        bodyHtml += `<div class="post-body-text">${safeFormatText(post.content)}</div>`;
      }
      if (post.media_type === 'image' && post.media_url) {
        bodyHtml += `
          <div class="post-media-container">
            <img class="post-media-img" src="${escapeHtml(post.media_url)}" alt="Post image" loading="lazy" data-lightbox-src="${escapeHtml(post.media_url)}" data-lightbox-caption="${escapeHtml(post.content)}">
          </div>
        `;
      } else if (post.media_type === 'video' && post.media_url) {
        bodyHtml += `
          <div class="post-media-container">
            <video class="post-media-video" src="${escapeHtml(post.media_url)}" controls playsinline preload="metadata"></video>
          </div>
        `;
      }
    }

    // Shared embedded post
    let sharedHtml = '';
    if (post.shared_post) {
      const sp = post.shared_post;
      sharedHtml = `
        <div class="shared-post-embed">
          <div class="shared-post-embed-header">
            <img src="${escapeHtml(sp.author_avatar)}" alt="">
            <div>
              <strong style="cursor:pointer" data-goto-profile="${sp.user_id}">${escapeHtml(sp.author_name)}</strong>
              <div style="font-size:11.5px;color:var(--text-secondary)">${timeAgo(sp.created_at)}</div>
            </div>
          </div>
          ${sp.content ? `<div class="shared-post-embed-body">${safeFormatText(sp.content)}</div>` : ''}
          ${
            sp.media_type === 'image' && sp.media_url
              ? `<img src="${escapeHtml(sp.media_url)}" alt="" style="width:100%;max-height:360px;object-fit:cover;cursor:zoom-in" data-lightbox-src="${escapeHtml(sp.media_url)}">`
              : sp.media_type === 'video' && sp.media_url
                ? `<video src="${escapeHtml(sp.media_url)}" controls playsinline style="width:100%;max-height:360px;background:#000"></video>`
                : ''
          }
        </div>
      `;
    }

    const commentsHtml = (post.comments || [])
      .map(
        (c) => `
      <div class="comment-item">
        <img src="${escapeHtml(c.author_avatar)}" alt="" style="cursor:pointer" data-goto-profile="${c.user_id}">
        <div style="flex:1;min-width:0">
          <div class="comment-bubble">
            <span class="comment-author" style="cursor:pointer" data-goto-profile="${c.user_id}">${escapeHtml(c.author_name)}</span>
            <div class="comment-text">${safeFormatText(c.content)}</div>
          </div>
          <div class="comment-meta">
            <span>${timeAgo(c.created_at)}</span>
            <button type="button" class="${c.viewer_liked ? 'liked' : ''}" data-like-comment="${c.id}">
              Like${c.like_count > 0 ? ` (${c.like_count})` : ''}
            </button>
            ${
              Number(c.user_id) === Number(state.user.id)
                ? `<button type="button" data-delete-comment="${c.id}">Delete</button>`
                : ''
            }
          </div>
        </div>
      </div>
    `
      )
      .join('');

    return `
      <article class="card post-card" data-post-card="${post.id}">
        <header class="post-header">
          <div class="post-author-info">
            <button type="button" class="post-avatar-btn" data-goto-profile="${post.user_id}">
              <img src="${escapeHtml(post.author_avatar)}" alt="${escapeHtml(post.author_name)}">
            </button>
            <div>
              <div>
                <button type="button" class="post-author-name" data-goto-profile="${post.user_id}">
                  ${escapeHtml(post.author_name)}
                </button>
                ${post.author_verified ? '<span class="verified-check" title="Verified Demo Profile">✓</span>' : ''}
                ${post.feeling ? `<span class="post-feeling-inline"> is ${escapeHtml(post.feeling)}</span>` : ''}
              </div>
              <div class="post-meta-line">
                <span>${timeAgo(post.created_at)}</span> · <span title="${escapeHtml(post.privacy)}">${privacyIcon}</span>
              </div>
            </div>
          </div>

          <div class="post-menu-wrap">
            <button type="button" class="mini-icon-btn" data-toggle-post-menu="${post.id}" aria-label="Post options">•••</button>
            <div class="post-menu-dropdown" id="post-menu-${post.id}" hidden>
              <button type="button" class="popover-item" data-save-post="${post.id}">
                <span>${post.isSaved ? '🔖' : '📑'}</span>
                <div><strong>${post.isSaved ? 'Unsave post' : 'Save post'}</strong></div>
              </button>
              ${
                isOwner
                  ? `
                <button type="button" class="popover-item" data-edit-post="${post.id}">
                  <span>✏️</span><div><strong>Edit post</strong></div>
                </button>
                <button type="button" class="popover-item danger-item" data-delete-post="${post.id}">
                  <span>🗑️</span><div><strong>Delete post</strong></div>
                </button>
              `
                  : ''
              }
            </div>
          </div>
        </header>

        ${bodyHtml}
        ${sharedHtml}

        <div class="post-stats-row">
          <div class="reaction-summary">
            ${
              post.reactionCount > 0
                ? `<span class="reaction-icons-stack">${topReacts}</span><span>${post.reactionCount}</span>`
                : '<span></span>'
            }
          </div>
          <div style="display:flex;gap:12px">
            ${post.commentCount > 0 ? `<span>${post.commentCount} comment${post.commentCount === 1 ? '' : 's'}</span>` : ''}
            ${post.shareCount > 0 ? `<span>${post.shareCount} share${post.shareCount === 1 ? '' : 's'}</span>` : ''}
          </div>
        </div>

        <div class="post-actions-bar">
          <div class="reaction-btn-wrapper">
            <div class="reaction-tray" role="group" aria-label="Choose a reaction">
              ${REACTIONS.map(
                (r) =>
                  `<button type="button" class="reaction-pick" data-react-post="${post.id}" data-react-type="${r.key}" title="${r.label}">${r.emoji}</button>`
              ).join('')}
            </div>
            <button type="button" class="post-action-btn ${viewerReact ? `reacted-${viewerReact.key}` : ''}" data-react-post="${post.id}" data-react-type="${viewerReact ? viewerReact.key : 'like'}">
              <span>${viewerReact ? viewerReact.emoji : '👍'}</span>
              <span>${viewerReact ? viewerReact.label : 'Like'}</span>
            </button>
          </div>

          <button type="button" class="post-action-btn" data-focus-comment="${post.id}">
            <span>💬</span><span>Comment</span>
          </button>

          <button type="button" class="post-action-btn" data-open-share="${post.id}">
            <span>↗️</span><span>Share</span>
          </button>
        </div>

        <div class="comments-section">
          <div class="comments-list">${commentsHtml}</div>
          <form class="comment-form" data-comment-form="${post.id}">
            <img src="${escapeHtml(state.user.avatar_url)}" alt="">
            <div class="comment-input-box">
              <input type="text" placeholder="Write a comment..." id="comment-input-${post.id}" autocomplete="off">
              <button type="button" class="mini-icon-btn" data-quick-emoji-comment="${post.id}" title="Add ❤️">❤️</button>
              <button type="submit" class="mini-icon-btn" aria-label="Send comment" title="Post comment">➤</button>
            </div>
          </form>
        </div>
      </article>
    `;
  }

  // ==================== PROFILE VIEW ====================
  function renderProfileView() {
    const data = state.profileData;
    if (!data) return;
    const u = data.user;
    const isSelf = Number(u.id) === Number(state.user.id);
    const rel = data.relationship?.status || 'none';

    let ctaHtml = '';
    if (isSelf) {
      ctaHtml = `
        <button type="button" class="btn-fb-primary" data-open-create-story="1">＋ Add to story</button>
        <button type="button" class="btn-secondary" id="open-profile-edit-btn">✏️ Edit profile</button>
      `;
    } else {
      let friendBtn = `<button type="button" class="btn-fb-primary" data-add-friend="${u.id}">➕ Add Friend</button>`;
      if (rel === 'friends') {
        friendBtn = `<button type="button" class="btn-secondary" data-remove-friend="${u.id}">✓ Friends (Unfriend)</button>`;
      } else if (rel === 'outgoing_request') {
        friendBtn = `<button type="button" class="btn-secondary" data-remove-friend="${u.id}">Cancel Request</button>`;
      } else if (rel === 'incoming_request') {
        friendBtn = `<button type="button" class="btn-fb-primary" data-accept-friend="${u.id}">Confirm Friend</button>`;
      }
      ctaHtml = `
        ${friendBtn}
        <button type="button" class="btn-fb-primary" data-open-chat="${u.id}">💬 Message</button>
        <button type="button" class="btn-secondary" data-call-voice="${u.id}">📞 Voice</button>
        <button type="button" class="btn-secondary" data-call-video="${u.id}">📹 Video</button>
      `;
    }

    const tabs = ['posts', 'about', 'friends', 'photos', 'videos'];
    const tabLabels = { posts: 'Posts', about: 'About', friends: 'Friends', photos: 'Photos', videos: 'Videos' };

    let bodyHtml = '';
    if (state.profileTab === 'posts') {
      bodyHtml = `
        <div class="profile-body-grid">
          <div>
            <div class="card intro-card">
              <h2>Intro</h2>
              ${u.bio ? `<p class="intro-bio">${escapeHtml(u.bio)}</p>` : ''}
              ${u.work ? `<div class="intro-detail-row"><span>💼</span><span>${escapeHtml(u.work)}</span></div>` : ''}
              ${u.education ? `<div class="intro-detail-row"><span>🎓</span><span>Studied at <strong>${escapeHtml(u.education)}</strong></span></div>` : ''}
              ${u.location ? `<div class="intro-detail-row"><span>🏠</span><span>Lives in <strong>${escapeHtml(u.location)}</strong></span></div>` : ''}
              ${u.relationship_status ? `<div class="intro-detail-row"><span>❤️</span><span>${escapeHtml(u.relationship_status)}</span></div>` : ''}
              ${isSelf ? `<button type="button" class="btn-secondary-block" style="margin-top:10px;margin-bottom:0" id="intro-edit-details-btn">Edit details</button>` : ''}
            </div>

            <div class="card intro-card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                <h2 style="margin:0">Photos</h2>
                <button type="button" class="link-btn" data-profile-tab="photos">See all photos</button>
              </div>
              <div class="media-grid-3">
                ${
                  data.photos.length
                    ? data.photos
                        .slice(0, 9)
                        .map(
                          (p) =>
                            `<button type="button" class="media-grid-tile" data-lightbox-src="${escapeHtml(p.media_url)}"><img src="${escapeHtml(p.media_url)}" alt=""></button>`
                        )
                        .join('')
                    : '<p style="grid-column:1/-1;color:var(--text-secondary);font-size:13.5px">No photos uploaded yet.</p>'
                }
              </div>
            </div>

            <div class="card intro-card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                <h2 style="margin:0">Friends (${data.friendCount})</h2>
                <button type="button" class="link-btn" data-profile-tab="friends">See all</button>
              </div>
              <div class="media-grid-3">
                ${data.friends
                  .slice(0, 9)
                  .map(
                    (f) => `
                  <button type="button" class="media-grid-tile" data-goto-profile="${f.id}" title="${escapeHtml(f.full_name)}">
                    <img src="${escapeHtml(f.avatar_url)}" alt="${escapeHtml(f.full_name)}">
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>

          <div>
            ${isSelf ? renderComposerCard() : ''}
            <div id="profile-feed-stream">${renderPostsList(state.posts)}</div>
          </div>
        </div>
      `;
    } else if (state.profileTab === 'about') {
      bodyHtml = `
        <div class="section-page-wrap">
          <div class="card intro-card" style="max-width:760px;margin:0 auto">
            <h2>About ${escapeHtml(u.full_name)}</h2>
            <div class="intro-detail-row"><span>📝</span><span><strong>Bio:</strong> ${escapeHtml(u.bio || 'Not added yet')}</span></div>
            <div class="intro-detail-row"><span>💼</span><span><strong>Work:</strong> ${escapeHtml(u.work || 'Not added yet')}</span></div>
            <div class="intro-detail-row"><span>🎓</span><span><strong>Education:</strong> ${escapeHtml(u.education || 'Not added yet')}</span></div>
            <div class="intro-detail-row"><span>🏠</span><span><strong>Location:</strong> ${escapeHtml(u.location || 'Not added yet')}</span></div>
            <div class="intro-detail-row"><span>❤️</span><span><strong>Relationship:</strong> ${escapeHtml(u.relationship_status || 'Not specified')}</span></div>
            <div class="intro-detail-row"><span>🎂</span><span><strong>Birthday:</strong> ${escapeHtml(u.dob || 'Not specified')}</span></div>
            <div class="intro-detail-row"><span>👤</span><span><strong>Gender:</strong> ${escapeHtml(u.gender || 'Not specified')}</span></div>
            <div class="intro-detail-row"><span>✉️</span><span><strong>Email:</strong> ${escapeHtml(u.email)}</span></div>
          </div>
        </div>
      `;
    } else if (state.profileTab === 'friends') {
      bodyHtml = `
        <div class="section-page-wrap">
          <div class="friends-grid">
            ${
              data.friends.length
                ? data.friends
                    .map(
                      (f) => `
                  <div class="friend-card">
                    <img class="friend-card-photo" src="${escapeHtml(f.avatar_url)}" alt="${escapeHtml(f.full_name)}" data-goto-profile="${f.id}">
                    <div class="friend-card-body">
                      <div class="friend-card-name" data-goto-profile="${f.id}">${escapeHtml(f.full_name)}</div>
                      <button type="button" class="btn-secondary" data-open-chat="${f.id}">💬 Message</button>
                    </div>
                  </div>
                `
                    )
                    .join('')
                : '<p>No friends yet.</p>'
            }
          </div>
        </div>
      `;
    } else if (state.profileTab === 'photos') {
      bodyHtml = `
        <div class="section-page-wrap">
          <div class="card intro-card">
            <h2>Photos (${data.photos.length})</h2>
            <div class="media-grid-3" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px">
              ${
                data.photos.length
                  ? data.photos
                      .map(
                        (p) =>
                          `<button type="button" class="media-grid-tile" data-lightbox-src="${escapeHtml(p.media_url)}" data-lightbox-caption="${escapeHtml(p.content)}"><img src="${escapeHtml(p.media_url)}" alt=""></button>`
                      )
                      .join('')
                  : '<p style="color:var(--text-secondary)">No photos uploaded yet.</p>'
              }
            </div>
          </div>
        </div>
      `;
    } else if (state.profileTab === 'videos') {
      bodyHtml = `
        <div class="section-page-wrap">
          <div class="card intro-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
              <h2 style="margin:0">Videos (${data.videos.length})</h2>
              ${isSelf ? '<button type="button" class="btn-fb-primary" data-open-composer="video">🎬 Upload Video</button>' : ''}
            </div>
            ${
              data.videos.length
                ? data.videos
                    .map(
                      (v) => `
                  <div style="margin-bottom:16px">
                    <video src="${escapeHtml(v.media_url)}" controls playsinline style="width:100%;max-height:460px;border-radius:10px;background:#000"></video>
                    ${v.content ? `<p style="margin:6px 0 0">${escapeHtml(v.content)}</p>` : ''}
                  </div>
                `
                    )
                    .join('')
                : '<p style="color:var(--text-secondary)">No videos uploaded yet. Click Upload Video to post one!</p>'
            }
          </div>
        </div>
      `;
    }

    document.getElementById('main-workspace').innerHTML = `
      <section class="profile-header-shell">
        <div class="profile-header-inner">
          <div class="profile-cover-box">
            <img src="${escapeHtml(u.cover_url)}" alt="Cover photo" data-lightbox-src="${escapeHtml(u.cover_url)}" style="cursor:zoom-in">
            ${isSelf ? `<button type="button" class="edit-cover-btn" id="open-cover-upload-btn">📷 Edit cover photo</button>` : ''}
          </div>
          <div class="profile-identity-row">
            <div class="profile-avatar-block">
              <div class="profile-avatar-frame">
                <img src="${escapeHtml(u.avatar_url)}" alt="${escapeHtml(u.full_name)}" data-lightbox-src="${escapeHtml(u.avatar_url)}" style="cursor:zoom-in">
                ${isSelf ? `<button type="button" class="edit-avatar-btn" id="open-avatar-upload-btn" title="Update profile picture" aria-label="Update profile picture">📷</button>` : ''}
              </div>
              <div class="profile-name-col">
                <h1>${escapeHtml(u.full_name)} ${u.is_verified ? '<span class="verified-check">✓</span>' : ''}</h1>
                <div class="profile-friend-count">${data.friendCount} friend${data.friendCount === 1 ? '' : 's'}</div>
                <div class="profile-friend-stack">
                  ${data.friends.slice(0, 6).map((f) => `<img src="${escapeHtml(f.avatar_url)}" alt="" title="${escapeHtml(f.full_name)}">`).join('')}
                </div>
              </div>
            </div>
            <div class="profile-cta-buttons">${ctaHtml}</div>
          </div>

          <div class="profile-tabs-bar">
            ${tabs
              .map(
                (t) =>
                  `<button type="button" class="profile-tab-btn ${state.profileTab === t ? 'active' : ''}" data-profile-tab="${t}">${tabLabels[t]}</button>`
              )
              .join('')}
          </div>
        </div>
      </section>
      ${bodyHtml}
    `;

    document.getElementById('open-avatar-upload-btn')?.addEventListener('click', () => openMediaUploadModal('avatar'));
    document.getElementById('open-cover-upload-btn')?.addEventListener('click', () => openMediaUploadModal('cover'));
    document.getElementById('open-profile-edit-btn')?.addEventListener('click', openProfileEditModal);
    document.getElementById('intro-edit-details-btn')?.addEventListener('click', openProfileEditModal);
  }

  // ==================== FRIENDS VIEW ====================
  function renderFriendsView() {
    const { incoming = [], suggestions = [], friends = [], outgoing = [] } = state.friendsData;
    const ws = document.getElementById('main-workspace');
    ws.innerHTML = `
      <div class="section-page-wrap">
        <div class="section-header-bar">
          <h1>👥 Friends</h1>
          <span style="color:var(--text-secondary)">${friends.length} friends · ${incoming.length} pending requests</span>
        </div>

        ${
          incoming.length
            ? `
          <h2>Friend Requests (${incoming.length})</h2>
          <div class="friends-grid">
            ${incoming
              .map(
                (u) => `
              <div class="friend-card">
                <img class="friend-card-photo" src="${escapeHtml(u.avatar_url)}" alt="" data-goto-profile="${u.id}">
                <div class="friend-card-body">
                  <div class="friend-card-name" data-goto-profile="${u.id}">${escapeHtml(u.full_name)}</div>
                  <div class="friend-card-sub">${escapeHtml(u.education || u.bio || '')}</div>
                  <button type="button" class="btn-fb-primary" data-accept-friend="${u.id}">Confirm</button>
                  <button type="button" class="btn-secondary" data-remove-friend="${u.id}">Delete</button>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        `
            : ''
        }

        <h2>People You May Know</h2>
        <div class="friends-grid">
          ${
            suggestions.length
              ? suggestions
                  .map(
                    (u) => `
                <div class="friend-card">
                  <img class="friend-card-photo" src="${escapeHtml(u.avatar_url)}" alt="" data-goto-profile="${u.id}">
                  <div class="friend-card-body">
                    <div class="friend-card-name" data-goto-profile="${u.id}">${escapeHtml(u.full_name)}</div>
                    <div class="friend-card-sub">${escapeHtml(u.education || u.location || '')}</div>
                    <button type="button" class="btn-fb-primary" data-add-friend="${u.id}">➕ Add Friend</button>
                    <button type="button" class="btn-secondary" data-open-chat="${u.id}">💬 Message</button>
                  </div>
                </div>
              `
                  )
                  .join('')
              : '<p style="color:var(--text-secondary)">No new suggestions right now.</p>'
          }
        </div>

        ${
          outgoing.length
            ? `
          <h2>Sent Requests (${outgoing.length})</h2>
          <div class="friends-grid">
            ${outgoing
              .map(
                (u) => `
              <div class="friend-card">
                <img class="friend-card-photo" src="${escapeHtml(u.avatar_url)}" alt="" data-goto-profile="${u.id}">
                <div class="friend-card-body">
                  <div class="friend-card-name" data-goto-profile="${u.id}">${escapeHtml(u.full_name)}</div>
                  <button type="button" class="btn-secondary" data-remove-friend="${u.id}">Cancel Request</button>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        `
            : ''
        }

        <h2>All Friends (${friends.length})</h2>
        <div class="friends-grid">
          ${
            friends.length
              ? friends
                  .map(
                    (u) => `
                <div class="friend-card">
                  <img class="friend-card-photo" src="${escapeHtml(u.avatar_url)}" alt="" data-goto-profile="${u.id}">
                  <div class="friend-card-body">
                    <div class="friend-card-name" data-goto-profile="${u.id}">${escapeHtml(u.full_name)}</div>
                    <div class="friend-card-sub">${escapeHtml(u.location || u.education || '')}</div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
                      <button type="button" class="btn-fb-primary" style="padding:7px" data-open-chat="${u.id}">💬 Chat</button>
                      <button type="button" class="btn-secondary" style="padding:7px" data-call-video="${u.id}">📹 Call</button>
                    </div>
                    <button type="button" class="btn-secondary" data-remove-friend="${u.id}">Unfriend</button>
                  </div>
                </div>
              `
                  )
                  .join('')
              : '<p style="color:var(--text-secondary)">Add friends above to start connecting!</p>'
          }
        </div>
      </div>
    `;
  }

  // ==================== WATCH (VIDEO) VIEW ====================
  function renderWatchStream() {
    if (!state.posts.length) {
      return `
        <div class="empty-state-card">
          <div class="empty-emoji">🎬</div>
          <h2>No videos posted yet</h2>
          <p>Upload any MP4/WebM video from your computer, or record a quick 3-second sample demo clip right here!</p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
            <button type="button" class="btn-fb-primary" data-open-composer="video">📤 Upload Video</button>
            <button type="button" class="btn-secondary" id="generate-sample-video-btn">🎥 Generate 3s Sample Video Post</button>
          </div>
        </div>
      `;
    }
    return renderPostsList(state.posts);
  }

  function renderWatchView() {
    document.getElementById('main-workspace').innerHTML = `
      <div class="section-page-wrap">
        <div class="watch-feed-col">
          <div class="section-header-bar">
            <h1>🎬 Watch — Videos</h1>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn-secondary" id="generate-sample-video-top-btn">🎥 Quick Demo Clip</button>
              <button type="button" class="btn-fb-primary" data-open-composer="video">📤 Upload Video</button>
            </div>
          </div>
          <div id="watch-feed-stream">${renderWatchStream()}</div>
        </div>
      </div>
    `;

    document.getElementById('generate-sample-video-btn')?.addEventListener('click', createQuickDemoVideoPost);
    document.getElementById('generate-sample-video-top-btn')?.addEventListener('click', createQuickDemoVideoPost);
  }

  /**
   * Generates a real playable 2.5s WebM video clip using Canvas + MediaRecorder
   * so anyone can verify real video uploading & playback with 1 click!
   */
  async function createQuickDemoVideoPost() {
    if (typeof MediaRecorder === 'undefined') {
      showToast('Use Upload Video to pick an MP4/WebM file from your device.');
      return;
    }
    showToast('Recording a 2.5s demo video clip...');
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(24);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    let frame = 0;
    const anim = setInterval(() => {
      frame += 1;
      const g = ctx.createLinearGradient(0, 0, 640, 360);
      g.addColorStop(0, '#0d47a1');
      g.addColorStop(1, '#7b2ff7');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.arc(120 + frame * 7, 180, 70, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('CSE444 Facebook Clone', 320, 165);
      ctx.font = '20px Segoe UI, sans-serif';
      ctx.fillText(`Uploaded by ${state.user.full_name} · Live Video Demo`, 320, 210);
    }, 42);

    recorder.onstop = async () => {
      clearInterval(anim);
      const blob = new Blob(chunks, { type: 'video/webm' });
      const fd = new FormData();
      fd.append('content', `Just shared a live demo video clip to Watch! 🎬✨ #Watch #CSE444`);
      fd.append('privacy', 'public');
      fd.append('media', blob, `demo-clip-${Date.now()}.webm`);
      try {
        await ApiClient.createPost(fd);
        showToast('Video uploaded and published to Watch! 🎬');
        loadView('watch');
      } catch (err) {
        showToast(err.message);
      }
    };

    recorder.start();
    setTimeout(() => recorder.stop(), 2400);
  }

  // ==================== SAVED VIEW ====================
  function renderSavedStream() {
    if (!state.posts.length) {
      return `
        <div class="empty-state-card">
          <div class="empty-emoji">🔖</div>
          <h2>No saved posts yet</h2>
          <p>Click the ••• button on any post in News Feed and choose <strong>Save post</strong> to bookmark it here.</p>
          <button type="button" class="btn-fb-primary" data-goto-view="home">Browse News Feed</button>
        </div>
      `;
    }
    return renderPostsList(state.posts);
  }

  function renderSavedView() {
    document.getElementById('main-workspace').innerHTML = `
      <div class="section-page-wrap">
        <div class="watch-feed-col">
          <div class="section-header-bar"><h1>🔖 Saved Posts</h1></div>
          <div id="saved-feed-stream">${renderSavedStream()}</div>
        </div>
      </div>
    `;
  }

  // ==================== FULL MESSENGER VIEW ====================
  function renderFullMessengerView() {
    const activePeer =
      state.contacts.find((c) => c.id === state.activeMessengerPeerId) ||
      state.conversations.find((c) => c.peer.id === state.activeMessengerPeerId)?.peer ||
      null;

    const mergedContacts = [...state.contacts];
    const convMap = new Map(state.conversations.map((c) => [c.peer.id, c]));
    mergedContacts.sort((a, b) => {
      const ca = convMap.get(a.id)?.lastMessage?.created_at || '';
      const cb = convMap.get(b.id)?.lastMessage?.created_at || '';
      return cb.localeCompare(ca);
    });

    const listHtml = mergedContacts
      .map((u) => {
        const conv = convMap.get(u.id);
        const online = state.onlineUserIds.has(Number(u.id)) || u.isOnline;
        const preview = conv?.lastMessage
          ? conv.lastMessage.content || (conv.lastMessage.media_url ? '📎 Media attachment' : '')
          : 'Start a conversation';
        return `
          <button type="button" class="msg-thread-item ${u.id === state.activeMessengerPeerId ? 'active' : ''}" data-select-messenger-peer="${u.id}">
            <span class="avatar-presence-wrap">
              <img src="${escapeHtml(u.avatar_url)}" alt="">
              <span class="online-dot" data-presence-user="${u.id}" ${online ? '' : 'hidden'}></span>
            </span>
            <div style="flex:1;min-width:0">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <strong style="font-size:14.5px">${escapeHtml(u.full_name)}</strong>
                ${conv?.unreadCount ? `<span class="demo-pill" style="background:var(--fb-blue);color:#fff">${conv.unreadCount}</span>` : ''}
              </div>
              <small style="display:block;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(preview)}</small>
            </div>
          </button>
        `;
      })
      .join('');

    const peerOnline = activePeer && (state.onlineUserIds.has(Number(activePeer.id)) || activePeer.isOnline);

    const peerCalls = state.callHistory
      .filter((c) => activePeer && (c.caller_id === activePeer.id || c.callee_id === activePeer.id))
      .slice(0, 6);

    document.getElementById('main-workspace').innerHTML = `
      <div class="messenger-page">
        <aside class="msg-sidebar">
          <div class="msg-sidebar-header">
            <h1>Chats</h1>
            <button type="button" class="btn-secondary-block" style="margin-bottom:0" id="msg-open-2nd-tab-btn">
              👥 Open 2nd Demo Window to Chat Live
            </button>
          </div>
          <div class="msg-list">${listHtml}</div>
        </aside>

        <section class="msg-main-pane">
          ${
            activePeer
              ? `
            <header class="msg-chat-header">
              <div class="chat-header-peer" data-goto-profile="${activePeer.id}">
                <span class="avatar-presence-wrap">
                  <img src="${escapeHtml(activePeer.avatar_url)}" alt="">
                  <span class="online-dot" data-presence-user="${activePeer.id}" ${peerOnline ? '' : 'hidden'}></span>
                </span>
                <div>
                  <strong>${escapeHtml(activePeer.full_name)}</strong>
                  <small>${peerOnline ? 'Active now' : 'Offline'}</small>
                </div>
              </div>
              <div class="chat-header-actions">
                <button type="button" class="chat-call-btn" data-call-voice="${activePeer.id}" title="Start Voice Call">📞</button>
                <button type="button" class="chat-call-btn" data-call-video="${activePeer.id}" title="Start Video Call">📹</button>
              </div>
            </header>

            <div class="msg-messages-scroll" id="full-msg-scroll"></div>
            <div class="typing-indicator" id="full-msg-typing" hidden></div>
            <div class="chat-emoji-panel" id="full-msg-emoji-panel" ${state.activeMessengerEmojiOpen ? '' : 'hidden'}></div>

            <form class="chat-popup-footer" id="full-msg-form">
              <label class="chat-call-btn" title="Send photo or video" style="cursor:pointer">
                📎<input type="file" id="full-msg-file" accept="image/*,video/*,audio/*" hidden>
              </label>
              <button type="button" class="chat-call-btn" id="full-msg-voice-btn" title="Record voice note">🎙️</button>
              <button type="button" class="chat-call-btn" id="full-msg-emoji-btn" title="Emoji picker">😊</button>
              <input type="text" class="chat-input-pill" id="full-msg-input" placeholder="Aa" autocomplete="off">
              <button type="button" class="chat-call-btn" id="full-msg-thumbs-btn" title="Send 👍">👍</button>
              <button type="submit" class="chat-call-btn" title="Send">➤</button>
            </form>
          `
              : '<div style="margin:auto;color:var(--text-secondary)">Select a conversation to start chatting</div>'
          }
        </section>

        <aside class="msg-info-pane">
          ${
            activePeer
              ? `
            <img class="info-avatar" src="${escapeHtml(activePeer.avatar_url)}" alt="">
            <h2 style="margin:0 0 4px;font-size:19px">${escapeHtml(activePeer.full_name)}</h2>
            <p style="margin:0 0 14px;font-size:13px;color:var(--text-secondary)">${peerOnline ? '🟢 Active now' : 'Offline'}</p>
            <div style="display:flex;justify-content:center;gap:10px;margin-bottom:18px">
              <button type="button" class="btn-secondary-sm" data-goto-profile="${activePeer.id}">👤 Profile</button>
              <button type="button" class="btn-secondary-sm" data-call-voice="${activePeer.id}">📞 Voice</button>
              <button type="button" class="btn-secondary-sm" data-call-video="${activePeer.id}">📹 Video</button>
            </div>
            <hr class="popover-hr">
            <h3 style="font-size:14px;text-align:left;margin:10px 0 8px">Recent Calls</h3>
            ${
              peerCalls.length
                ? peerCalls
                    .map(
                      (c) => `
                  <div style="text-align:left;font-size:12.5px;padding:6px 8px;border-radius:6px;background:var(--bg-input);margin-bottom:6px">
                    <strong>${c.call_type === 'video' ? '📹 Video' : '📞 Voice'}</strong> · ${escapeHtml(c.status)}
                    ${c.duration_seconds > 0 ? ` (${FBUtils.formatTimer(c.duration_seconds)})` : ''}
                    <div style="color:var(--text-secondary);font-size:11px">${timeAgo(c.started_at)}</div>
                  </div>
                `
                    )
                    .join('')
                : '<p style="font-size:12.5px;color:var(--text-secondary);text-align:left">No calls with this contact yet.</p>'
            }
          `
              : ''
          }
        </aside>
      </div>
    `;

    renderFullMessengerMessages();
    bindFullMessengerControls(activePeer);
    document.getElementById('msg-open-2nd-tab-btn')?.addEventListener('click', openSecondDemoWindow);
  }

  function renderChatBubbleRow(m, peerAvatar) {
    const mine = Number(m.sender_id) === Number(state.user.id);
    if (m.msg_type === 'call_log') {
      return `
        <div class="chat-row call-log-row">
          <div class="chat-bubble call-pill-msg">${escapeHtml(m.content)} · <span style="opacity:0.75">${timeAgo(m.created_at)}</span></div>
        </div>
      `;
    }

    const emojiOnly = !m.media_url && isEmojiOnly(m.content);
    let mediaPart = '';
    if (m.media_url) {
      if (m.msg_type === 'image') {
        mediaPart = `<img class="chat-media-img" src="${escapeHtml(m.media_url)}" alt="Photo" data-lightbox-src="${escapeHtml(m.media_url)}">`;
      } else if (m.msg_type === 'video') {
        mediaPart = `<video class="chat-media-video" src="${escapeHtml(m.media_url)}" controls playsinline></video>`;
      } else if (m.msg_type === 'audio') {
        mediaPart = `<audio class="chat-media-audio" src="${escapeHtml(m.media_url)}" controls></audio>`;
      }
    }

    return `
      <div class="chat-row ${mine ? 'mine' : ''}">
        ${!mine ? `<img class="chat-mini-avatar" src="${escapeHtml(m.sender_avatar || peerAvatar)}" alt="">` : ''}
        <div class="chat-bubble ${emojiOnly ? 'emoji-only' : ''}" title="${timeAgo(m.created_at)}">
          ${m.content ? `<div>${escapeHtml(m.content)}</div>` : ''}
          ${mediaPart}
          ${m.reaction ? `<span class="msg-reaction-chip">${escapeHtml(m.reaction)}</span>` : ''}
        </div>
        <button type="button" class="msg-react-trigger" data-react-msg="${m.id}" title="React ❤️">😊</button>
      </div>
    `;
  }

  function renderFullMessengerMessages() {
    const scroll = document.getElementById('full-msg-scroll');
    if (!scroll) return;
    const peer = state.contacts.find((c) => c.id === state.activeMessengerPeerId);
    scroll.innerHTML = state.activeMessengerMessages.length
      ? state.activeMessengerMessages.map((m) => renderChatBubbleRow(m, peer?.avatar_url)).join('')
      : '<p style="text-align:center;color:var(--text-secondary);margin-top:40px">Say hi! 👋 Send a message, emoji, photo, video, or start a call.</p>';
    scroll.scrollTop = scroll.scrollHeight;
  }

  function bindFullMessengerControls(activePeer) {
    if (!activePeer) return;
    const form = document.getElementById('full-msg-form');
    const input = document.getElementById('full-msg-input');
    const fileInput = document.getElementById('full-msg-file');
    const emojiBtn = document.getElementById('full-msg-emoji-btn');
    const emojiPanel = document.getElementById('full-msg-emoji-panel');
    const thumbsBtn = document.getElementById('full-msg-thumbs-btn');
    const voiceBtn = document.getElementById('full-msg-voice-btn');

    renderEmojiPicker(emojiPanel, (emoji) => {
      input.value += emoji;
      input.focus();
    });

    emojiBtn.addEventListener('click', () => {
      state.activeMessengerEmojiOpen = !state.activeMessengerEmojiOpen;
      emojiPanel.hidden = !state.activeMessengerEmojiOpen;
    });

    input.addEventListener('input', () => emitTyping(activePeer.id));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      await sendChatPayload(activePeer.id, { content: text });
    });

    thumbsBtn.addEventListener('click', () => sendChatPayload(activePeer.id, { content: '👍', msgType: 'emoji' }));

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files[0];
      if (!file) return;
      fileInput.value = '';
      await sendChatPayload(activePeer.id, { file });
    });

    bindVoiceNoteRecorder(voiceBtn, activePeer.id);
  }

  // ==================== FLOATING FACEBOOK CHAT POPUPS ====================
  async function openFloatingChat(peerId, silent = false) {
    const pid = Number(peerId);
    if (!pid || pid === state.user.id) return;

    const existing = state.openChats.find((c) => c.peer.id === pid);
    if (existing) {
      existing.minimized = false;
      renderChatDock();
      return;
    }

    try {
      const data = await ApiClient.getMessages(pid);
      if (state.openChats.length >= 3) {
        state.openChats.shift();
      }
      state.openChats.push({
        peer: data.peer,
        messages: data.messages || [],
        minimized: false,
        emojiOpen: false,
        typing: '',
      });
      renderChatDock();
      refreshConversations();
      if (!silent) {
        setTimeout(() => document.querySelector(`[data-chat-input="${pid}"]`)?.focus(), 60);
      }
    } catch (err) {
      if (!silent) showToast(err.message);
    }
  }

  function renderChatDock() {
    const dock = document.getElementById('chat-dock');
    if (!dock) return;
    if (state.view === 'messenger') {
      dock.innerHTML = '';
      return;
    }

    dock.innerHTML = state.openChats
      .map((win) => {
        const pid = win.peer.id;
        const online = state.onlineUserIds.has(Number(pid)) || win.peer.isOnline;
        return `
          <section class="chat-popup ${win.minimized ? 'minimized' : ''}" data-chat-win="${pid}" aria-label="Chat with ${escapeHtml(win.peer.full_name)}">
            <header class="chat-popup-header">
              <div class="chat-header-peer" data-toggle-min-chat="${pid}">
                <span class="avatar-presence-wrap">
                  <img src="${escapeHtml(win.peer.avatar_url)}" alt="">
                  <span class="online-dot" data-presence-user="${pid}" ${online ? '' : 'hidden'}></span>
                </span>
                <div>
                  <strong>${escapeHtml(win.peer.full_name)}</strong>
                  <small>${online ? 'Active now' : 'Offline'}</small>
                </div>
              </div>
              <div class="chat-header-actions">
                <button type="button" class="chat-call-btn" data-call-voice="${pid}" title="Voice call">📞</button>
                <button type="button" class="chat-call-btn" data-call-video="${pid}" title="Video call">📹</button>
                <button type="button" class="chat-call-btn" data-toggle-min-chat="${pid}" title="Minimize">─</button>
                <button type="button" class="chat-call-btn" data-close-chat="${pid}" title="Close">✕</button>
              </div>
            </header>

            <div class="chat-popup-body" data-chat-scroll="${pid}">
              ${
                win.messages.length
                  ? win.messages.map((m) => renderChatBubbleRow(m, win.peer.avatar_url)).join('')
                  : '<p style="text-align:center;color:var(--text-secondary);font-size:13px;margin:auto">Say hello! 👋</p>'
              }
            </div>
            <div class="typing-indicator" data-chat-typing="${pid}" ${win.typing ? '' : 'hidden'}>${escapeHtml(win.typing)}</div>
            <div class="chat-emoji-panel" data-chat-emoji-panel="${pid}" ${win.emojiOpen ? '' : 'hidden'}></div>

            <form class="chat-popup-footer" data-chat-form="${pid}">
              <label class="chat-call-btn" title="Attach photo/video" style="cursor:pointer">
                📎<input type="file" data-chat-file="${pid}" accept="image/*,video/*,audio/*" hidden>
              </label>
              <button type="button" class="chat-call-btn" data-chat-voice="${pid}" title="Record voice note">🎙️</button>
              <button type="button" class="chat-call-btn" data-chat-emoji-toggle="${pid}" title="Emoji">😊</button>
              <input type="text" class="chat-input-pill" data-chat-input="${pid}" placeholder="Aa" autocomplete="off">
              <button type="button" class="chat-call-btn" data-chat-thumbs="${pid}" title="Send 👍">👍</button>
            </form>
          </section>
        `;
      })
      .join('');

    // Wire per-popup emoji pickers, scroll-to-bottom, file & voice handlers
    state.openChats.forEach((win) => {
      const pid = win.peer.id;
      const scroller = dock.querySelector(`[data-chat-scroll="${pid}"]`);
      if (scroller) scroller.scrollTop = scroller.scrollHeight;

      const panel = dock.querySelector(`[data-chat-emoji-panel="${pid}"]`);
      const input = dock.querySelector(`[data-chat-input="${pid}"]`);
      if (panel && input) {
        renderEmojiPicker(panel, (emoji) => {
          input.value += emoji;
          input.focus();
        });
      }

      const fileEl = dock.querySelector(`[data-chat-file="${pid}"]`);
      fileEl?.addEventListener('change', async () => {
        const f = fileEl.files[0];
        if (!f) return;
        fileEl.value = '';
        await sendChatPayload(pid, { file: f });
      });

      const voiceBtn = dock.querySelector(`[data-chat-voice="${pid}"]`);
      if (voiceBtn) bindVoiceNoteRecorder(voiceBtn, pid);
    });
  }

  function emitTyping(peerId) {
    if (!state.socket) return;
    state.socket.emit('chat:typing', { toUserId: peerId, isTyping: true });
    clearTimeout(state.typingTimers.get(peerId));
    state.typingTimers.set(
      peerId,
      setTimeout(() => {
        state.socket?.emit('chat:typing', { toUserId: peerId, isTyping: false });
      }, 1500)
    );
  }

  async function sendChatPayload(peerId, { content = '', msgType = 'text', file = null }) {
    const fd = new FormData();
    if (content) fd.append('content', content);
    fd.append('msgType', msgType);
    if (file) fd.append('media', file);
    try {
      const res = await ApiClient.sendMessage(peerId, fd);
      state.socket?.emit('chat:typing', { toUserId: peerId, isTyping: false });
      // In HTTP-polling serverless mode (Vercel), append sent message immediately
      if ((!state.socket || !state.socket.connected) && res?.message) {
        const message = res.message;
        const openWin = state.openChats.find((c) => c.peer.id === Number(peerId));
        if (openWin && !openWin.messages.some((m) => m.id === message.id)) {
          openWin.messages.push(message);
          renderChatDock();
        }
        if (state.view === 'messenger' && state.activeMessengerPeerId === Number(peerId)) {
          if (!state.activeMessengerMessages.some((m) => m.id === message.id)) {
            state.activeMessengerMessages.push(message);
          }
          renderFullMessengerMessages();
        }
        refreshConversations();
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  function bindVoiceNoteRecorder(btn, peerId) {
    let recorder = null;
    let chunks = [];

    btn.addEventListener('click', async () => {
      if (recorder && recorder.state === 'recording') {
        recorder.stop();
        btn.textContent = '🎙️';
        btn.style.color = '';
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        showToast('Microphone recording unavailable — sending quick voice emoji instead!');
        await sendChatPayload(peerId, { content: '🎙️ Voice greeting!', msgType: 'text' });
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        chunks = [];
        recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunks, { type: 'audio/webm' });
          const file = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
          await sendChatPayload(peerId, { file, msgType: 'audio' });
          showToast('Voice note sent 🎙️');
        };
        recorder.start();
        btn.textContent = '⏹️';
        btn.style.color = '#e41e3f';
        showToast('Recording voice note... click ⏹️ to send');
      } catch (_) {
        showToast('Microphone permission denied.');
      }
    });
  }

  // ==================== HEADER & POPOVERS ====================
  function closeAllHeaderPopovers() {
    ['quick-create-popover', 'messenger-popover', 'notif-popover', 'account-popover', 'search-results-dropdown'].forEach(
      (id) => {
        const el = document.getElementById(id);
        if (el) el.hidden = true;
      }
    );
    document.querySelectorAll('.topbar-right .icon-circle-btn').forEach((b) => b.classList.remove('active'));
  }

  function toggleHeaderPopover(popoverId, btnId, onOpen) {
    const el = document.getElementById(popoverId);
    const wasHidden = el.hidden;
    closeAllHeaderPopovers();
    if (wasHidden) {
      el.hidden = false;
      document.getElementById(btnId)?.classList.add('active');
      if (onOpen) onOpen();
    }
  }

  function bindTopbarHandlers() {
    document.getElementById('nav-brand-btn').addEventListener('click', () => loadView('home'));

    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.addEventListener('click', () => loadView(tab.dataset.view));
    });

    document.getElementById('quick-create-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleHeaderPopover('quick-create-popover', 'quick-create-btn');
    });

    document.getElementById('qc-post-btn').addEventListener('click', () => {
      closeAllHeaderPopovers();
      openPostComposerModal('text');
    });
    document.getElementById('qc-story-btn').addEventListener('click', () => {
      closeAllHeaderPopovers();
      openCreateStoryModal();
    });
    document.getElementById('qc-video-btn').addEventListener('click', () => {
      closeAllHeaderPopovers();
      openPostComposerModal('video');
    });

    document.getElementById('messenger-menu-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleHeaderPopover('messenger-popover', 'messenger-menu-btn', renderMessengerPopover);
    });

    document.getElementById('open-full-messenger-btn').addEventListener('click', () => {
      closeAllHeaderPopovers();
      loadView('messenger');
    });

    document.getElementById('notif-menu-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleHeaderPopover('notif-popover', 'notif-menu-btn', renderNotifPopover);
    });

    document.getElementById('mark-all-notifs-btn').addEventListener('click', async () => {
      await ApiClient.markAllNotifsRead();
      state.notifications.forEach((n) => (n.is_read = true));
      state.unreadNotifs = 0;
      updateBadges();
      renderNotifPopover();
    });

    document.getElementById('account-menu-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleHeaderPopover('account-popover', 'account-menu-btn');
    });

    document.getElementById('acct-goto-profile').addEventListener('click', () => {
      closeAllHeaderPopovers();
      loadView('profile', { userId: state.user.id });
    });

    document.getElementById('acct-open-second-demo').addEventListener('click', () => {
      closeAllHeaderPopovers();
      openSecondDemoWindow();
    });

    document.getElementById('acct-open-architecture').addEventListener('click', () => {
      closeAllHeaderPopovers();
      openArchitectureModal();
    });

    document.getElementById('acct-logout-btn').addEventListener('click', async () => {
      closeAllHeaderPopovers();
      if (state.pollTimer) {
        clearInterval(state.pollTimer);
        state.pollTimer = null;
      }
      if (state.pollAbort) {
        state.pollAbort.abort();
        state.pollAbort = null;
      }
      const oldToken = ApiClient.getToken();
      state.user = null;
      ApiClient.clearToken();
      resetSessionState();
      if (oldToken) {
        fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${oldToken}` },
        }).catch(() => {});
      }
      await showAuthView();
      showToast('Logged out successfully.');
    });

    // Global Live Search
    const searchInput = document.getElementById('global-search-input');
    const searchDrop = document.getElementById('search-results-dropdown');
    let searchTimer = null;

    searchInput.addEventListener('input', () => {
      const q = searchInput.value.trim();
      clearTimeout(searchTimer);
      if (!q) {
        searchDrop.hidden = true;
        return;
      }
      searchTimer = setTimeout(async () => {
        try {
          const { users, posts } = await ApiClient.searchGlobal(q);
          searchDrop.innerHTML = `
            <div style="font-size:12px;font-weight:700;color:var(--text-secondary);padding:4px 8px">People (${users.length})</div>
            ${
              users.length
                ? users
                    .map(
                      (u) => `
                  <button type="button" class="popover-item" data-goto-profile="${u.id}">
                    <img src="${escapeHtml(u.avatar_url)}" alt="" style="width:36px;height:36px;border-radius:50%;object-fit:cover;object-position:center 20%">
                    <div><strong>${escapeHtml(u.full_name)}</strong><small>${escapeHtml(u.education || u.location || '')}</small></div>
                  </button>
                `
                    )
                    .join('')
                : '<div style="padding:6px 10px;font-size:13px;color:var(--text-secondary)">No people found</div>'
            }
            <hr class="popover-hr">
            <div style="font-size:12px;font-weight:700;color:var(--text-secondary);padding:4px 8px">Posts (${posts.length})</div>
            ${
              posts.length
                ? posts
                    .slice(0, 4)
                    .map(
                      (p) => `
                  <button type="button" class="popover-item" data-goto-profile="${p.user_id}">
                    <span class="popover-icon">📝</span>
                    <div><strong>${escapeHtml(p.author_name)}</strong><small>${escapeHtml((p.content || 'Media post').slice(0, 60))}</small></div>
                  </button>
                `
                    )
                    .join('')
                : '<div style="padding:6px 10px;font-size:13px;color:var(--text-secondary)">No matching posts</div>'
            }
          `;
          searchDrop.hidden = false;
        } catch (_) {}
      }, 220);
    });

    // Close popovers on outside click
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.topbar')) {
        closeAllHeaderPopovers();
      }
      if (!e.target.closest('.post-menu-wrap')) {
        document.querySelectorAll('.post-menu-dropdown').forEach((m) => (m.hidden = true));
      }
    });
  }

  async function renderMessengerPopover() {
    await refreshConversations();
    const list = document.getElementById('messenger-popover-list');
    const items = state.contacts.map((c) => {
      const conv = state.conversations.find((x) => x.peer.id === c.id);
      const online = state.onlineUserIds.has(Number(c.id)) || c.isOnline;
      return `
        <button type="button" class="popover-item ${conv?.unreadCount ? 'unread' : ''}" data-open-chat="${c.id}">
          <span class="avatar-presence-wrap">
            <img src="${escapeHtml(c.avatar_url)}" alt="">
            <span class="online-dot" data-presence-user="${c.id}" ${online ? '' : 'hidden'}></span>
          </span>
          <div style="flex:1;min-width:0">
            <strong>${escapeHtml(c.full_name)}</strong>
            <small>${escapeHtml(conv?.lastMessage?.content || 'Click to chat or call')}</small>
          </div>
        </button>
      `;
    });
    list.innerHTML = items.join('') || '<p style="padding:12px;color:var(--text-secondary)">No contacts yet.</p>';
  }

  async function renderNotifPopover() {
    await refreshNotifications();
    const list = document.getElementById('notif-popover-list');
    if (!state.notifications.length) {
      list.innerHTML = '<p style="padding:16px;text-align:center;color:var(--text-secondary)">No notifications yet.</p>';
      return;
    }
    list.innerHTML = state.notifications
      .map(
        (n) => `
      <button type="button" class="popover-item ${n.is_read ? '' : 'unread'}" data-open-notif="${n.id}" data-notif-type="${n.type}" data-notif-actor="${n.actor_id}">
        <img src="${escapeHtml(n.actor_avatar)}" alt="" style="width:42px;height:42px;border-radius:50%;object-fit:cover;object-position:center 20%;flex-shrink:0">
        <div>
          <strong style="font-weight:${n.is_read ? '500' : '700'}">${escapeHtml(n.text)}</strong>
          <small>${timeAgo(n.created_at)}</small>
        </div>
      </button>
    `
      )
      .join('');
  }

  function openSecondDemoWindow() {
    const otherEmail =
      state.user?.email === 'spriha@facebook.demo' ? 'puja@facebook.demo' : 'spriha@facebook.demo';
    window.open(`/?demo=${encodeURIComponent(otherEmail)}`, '_blank');
  }

  // ==================== MODALS: POST, STORY, PROFILE, MEDIA, SHARE, ARCH ====================
  function bindModalHandlers() {
    // 1. Create / Edit Post Modal
    const postForm = document.getElementById('create-post-form');
    const postContent = document.getElementById('post-content-input');
    const postBgBox = document.getElementById('post-bg-preview-box');
    const postMediaInput = document.getElementById('post-media-input');
    const postDropzone = document.getElementById('post-media-dropzone');
    const postMediaEmpty = document.getElementById('post-media-empty');
    const postMediaPreview = document.getElementById('post-media-preview');
    const postEmojiDrawer = document.getElementById('post-emoji-drawer');
    const postFeelingDrawer = document.getElementById('post-feeling-drawer');

    renderEmojiPicker(postEmojiDrawer, (emoji) => {
      postContent.value += emoji;
      postContent.focus();
    });

    postFeelingDrawer.innerHTML = FEELINGS.map(
      (f) => `<button type="button" class="feeling-chip" data-pick-feeling="${escapeHtml(f)}">${escapeHtml(f)}</button>`
    ).join('');

    postFeelingDrawer.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-pick-feeling]');
      if (!chip) return;
      const val = chip.dataset.pickFeeling;
      state.selectedPostFeeling = state.selectedPostFeeling === val ? '' : val;
      postFeelingDrawer.querySelectorAll('.feeling-chip').forEach((c) => {
        c.classList.toggle('active', c.dataset.pickFeeling === state.selectedPostFeeling);
      });
      const badge = document.getElementById('composer-feeling-badge');
      badge.textContent = state.selectedPostFeeling ? `is ${state.selectedPostFeeling}` : '';
      badge.hidden = !state.selectedPostFeeling;
    });

    document.getElementById('post-emoji-btn').addEventListener('click', () => {
      postEmojiDrawer.hidden = !postEmojiDrawer.hidden;
    });

    document.getElementById('toggle-post-media-btn').addEventListener('click', () => {
      postDropzone.hidden = false;
      setPostBg('');
    });

    document.getElementById('toggle-post-feeling-btn').addEventListener('click', () => {
      postFeelingDrawer.hidden = !postFeelingDrawer.hidden;
    });

    document.querySelectorAll('#bg-swatches-bar .swatch-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.selectedPostFile) {
          showToast('Remove the attached photo/video first to use a colored background.');
          return;
        }
        setPostBg(btn.dataset.bg);
      });
    });

    function setPostBg(bg) {
      state.selectedPostBg = bg;
      document.querySelectorAll('#bg-swatches-bar .swatch-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.bg === bg);
      });
      postBgBox.style.background = bg || '';
      postBgBox.classList.toggle('colored', Boolean(bg));
    }

    postMediaInput.addEventListener('change', () => {
      const file = postMediaInput.files[0];
      if (!file) return;
      state.selectedPostFile = file;
      setPostBg('');
      const url = URL.createObjectURL(file);
      postMediaEmpty.hidden = true;
      postMediaPreview.hidden = false;
      if (file.type.startsWith('video/')) {
        postMediaPreview.innerHTML = `<video src="${url}" controls playsinline></video>`;
      } else {
        postMediaPreview.innerHTML = `<img src="${url}" alt="Selected media">`;
      }
    });

    document.getElementById('clear-post-media-btn').addEventListener('click', () => {
      state.selectedPostFile = null;
      postMediaInput.value = '';
      postMediaPreview.innerHTML = '';
      postMediaPreview.hidden = true;
      postMediaEmpty.hidden = false;
      postDropzone.hidden = true;
    });

    postForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('post-form-error');
      errBox.hidden = true;
      const editId = document.getElementById('post-edit-id').value;
      const content = postContent.value.trim();
      const privacy = document.getElementById('post-privacy-select').value;
      const submitBtn = document.getElementById('post-submit-btn');

      submitBtn.disabled = true;
      submitBtn.textContent = editId ? 'Saving...' : 'Posting...';
      try {
        if (editId) {
          await ApiClient.updatePost(editId, { content, privacy, feeling: state.selectedPostFeeling });
          showToast('Post updated!');
        } else {
          const fd = new FormData();
          fd.append('content', content);
          fd.append('privacy', privacy);
          fd.append('feeling', state.selectedPostFeeling);
          fd.append('backgroundStyle', state.selectedPostBg);
          if (state.selectedPostFile) {
            fd.append('media', state.selectedPostFile);
          }
          await ApiClient.createPost(fd);
          showToast(state.selectedPostFile?.type.startsWith('video/') ? 'Video posted! 🎬' : 'Post published! ✨');
        }
        document.getElementById('create-post-dialog').close('posted');
        await refreshCurrentPostsOnly();
        if (state.view === 'profile') loadView('profile', { userId: state.profileUserId, tab: state.profileTab });
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = editId ? 'Save' : 'Post';
      }
    });

    // 2. Create Story Modal
    const storyCaption = document.getElementById('story-caption-input');
    const storyStage = document.getElementById('story-preview-stage');
    const storyLive = document.getElementById('story-caption-preview');
    const storyFileInput = document.getElementById('story-media-input');
    const storyMediaWrap = document.getElementById('story-media-preview-wrap');

    storyCaption.addEventListener('input', () => {
      storyLive.textContent = storyCaption.value.trim() || 'Your story text appears here...';
    });

    document.querySelectorAll('.story-bg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedStoryBg = btn.dataset.storyBg;
        storyStage.style.background = state.selectedStoryBg;
        document.querySelectorAll('.story-bg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    storyFileInput.addEventListener('change', () => {
      const f = storyFileInput.files[0];
      if (!f) return;
      state.selectedStoryFile = f;
      const url = URL.createObjectURL(f);
      storyMediaWrap.hidden = false;
      storyMediaWrap.innerHTML = f.type.startsWith('video/')
        ? `<video src="${url}" autoplay muted loop playsinline></video>`
        : `<img src="${url}" alt="">`;
    });

    document.getElementById('create-story-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData();
      fd.append('caption', storyCaption.value.trim());
      fd.append('bgColor', state.selectedStoryBg);
      if (state.selectedStoryFile) fd.append('media', state.selectedStoryFile);
      try {
        await ApiClient.createStory(fd);
        document.getElementById('create-story-dialog').close('created');
        showToast('Added to your Story! ✨');
        await refreshStories();
        if (state.view === 'home') renderHomeView();
      } catch (err) {
        showToast(err.message);
      }
    });

    // 3. Edit Profile Form
    document.getElementById('profile-edit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await ApiClient.updateProfile({
          first_name: document.getElementById('ep-first').value.trim(),
          last_name: document.getElementById('ep-last').value.trim(),
          bio: document.getElementById('ep-bio').value.trim(),
          work: document.getElementById('ep-work').value.trim(),
          education: document.getElementById('ep-edu').value.trim(),
          location: document.getElementById('ep-loc').value.trim(),
          relationship_status: document.getElementById('ep-rel').value,
        });
        state.user = res.user;
        syncUserChrome();
        document.getElementById('profile-edit-dialog').close('saved');
        showToast('Profile details updated!');
        loadView('profile', { userId: state.user.id, tab: state.profileTab });
      } catch (err) {
        showToast(err.message);
      }
    });

    // 4. Avatar & Cover Photo Upload Modal
    const muFileInput = document.getElementById('mu-file-input');
    const muPreviewImg = document.getElementById('mu-preview-img');

    muFileInput.addEventListener('change', () => {
      const f = muFileInput.files[0];
      if (!f) return;
      state.selectedMediaUploadFile = f;
      muPreviewImg.src = URL.createObjectURL(f);
    });

    document.getElementById('media-upload-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('mu-error');
      errBox.hidden = true;
      if (!state.selectedMediaUploadFile) {
        errBox.textContent = 'Please select an image file first.';
        errBox.hidden = false;
        return;
      }
      const kind = document.getElementById('mu-kind').value;
      const fd = new FormData();
      fd.append(kind, state.selectedMediaUploadFile);
      fd.append('caption', document.getElementById('mu-caption').value.trim());
      fd.append('shareToFeed', document.getElementById('mu-share-feed').checked ? 'true' : 'false');

      const btn = document.getElementById('mu-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Uploading...';
      try {
        const res = kind === 'cover' ? await ApiClient.uploadCover(fd) : await ApiClient.uploadAvatar(fd);
        state.user = res.user;
        syncUserChrome();
        document.getElementById('media-upload-dialog').close('uploaded');
        showToast(kind === 'cover' ? 'Cover photo updated! 🖼️' : 'Profile picture updated! 📷');
        loadView('profile', { userId: state.user.id, tab: 'posts' });
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save Photo';
      }
    });

    // 5. Share Post Form
    document.getElementById('share-post-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const postId = document.getElementById('share-target-id').value;
      const caption = document.getElementById('share-caption-input').value.trim();
      try {
        await ApiClient.sharePost(postId, { content: caption, privacy: 'public' });
        document.getElementById('share-post-dialog').close('shared');
        showToast('Post shared to your timeline! ↗️');
        await refreshCurrentPostsOnly();
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  function openPostComposerModal(mode = 'text', editPost = null) {
    const dlg = document.getElementById('create-post-dialog');
    const title = document.getElementById('post-dialog-title');
    const submitBtn = document.getElementById('post-submit-btn');
    const editInput = document.getElementById('post-edit-id');
    const contentEl = document.getElementById('post-content-input');
    const dropzone = document.getElementById('post-media-dropzone');
    const feelingDrawer = document.getElementById('post-feeling-drawer');
    const mediaEmpty = document.getElementById('post-media-empty');
    const mediaPreview = document.getElementById('post-media-preview');
    const mediaInput = document.getElementById('post-media-input');
    const bgBox = document.getElementById('post-bg-preview-box');
    const errBox = document.getElementById('post-form-error');

    errBox.hidden = true;
    state.selectedPostFile = null;
    state.selectedPostBg = '';
    state.selectedPostFeeling = editPost?.feeling || '';
    mediaInput.value = '';
    mediaPreview.innerHTML = '';
    mediaPreview.hidden = true;
    mediaEmpty.hidden = false;
    bgBox.style.background = '';
    bgBox.classList.remove('colored');
    document.getElementById('post-emoji-drawer').hidden = true;

    const badge = document.getElementById('composer-feeling-badge');
    badge.textContent = state.selectedPostFeeling ? `is ${state.selectedPostFeeling}` : '';
    badge.hidden = !state.selectedPostFeeling;

    if (editPost) {
      title.textContent = 'Edit post';
      submitBtn.textContent = 'Save';
      editInput.value = String(editPost.id);
      contentEl.value = editPost.content || '';
      document.getElementById('post-privacy-select').value = editPost.privacy || 'public';
      dropzone.hidden = true;
      feelingDrawer.hidden = true;
    } else {
      title.textContent = mode === 'video' ? 'Upload Video Post' : 'Create post';
      submitBtn.textContent = 'Post';
      editInput.value = '';
      contentEl.value = '';
      contentEl.placeholder =
        mode === 'video'
          ? `Describe your video, ${state.user.first_name}...`
          : `What's on your mind, ${state.user.first_name}?`;
      document.getElementById('post-privacy-select').value = 'public';
      dropzone.hidden = !(mode === 'media' || mode === 'video');
      feelingDrawer.hidden = mode !== 'feeling';
    }

    dlg.showModal();
  }

  function openCreateStoryModal() {
    state.selectedStoryFile = null;
    document.getElementById('story-caption-input').value = '';
    document.getElementById('story-caption-preview').textContent = 'Your story text appears here...';
    document.getElementById('story-media-input').value = '';
    const wrap = document.getElementById('story-media-preview-wrap');
    wrap.innerHTML = '';
    wrap.hidden = true;
    document.getElementById('create-story-dialog').showModal();
  }

  async function openStoryViewer(storyId) {
    const idx = state.stories.findIndex((s) => s.id === Number(storyId));
    if (idx < 0) return;
    const story = state.stories[idx];
    ApiClient.viewStory(story.id).catch(() => {});
    story.viewed_by_me = true;

    const dlg = document.getElementById('story-viewer-dialog');
    const shell = document.getElementById('story-viewer-content');
    const isMine = Number(story.user_id) === Number(state.user.id);

    const mediaLayer =
      story.media_type === 'image' && story.media_url
        ? `<img src="${escapeHtml(story.media_url)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">`
        : story.media_type === 'video' && story.media_url
          ? `<video src="${escapeHtml(story.media_url)}" autoplay controls playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></video>`
          : `<div style="position:absolute;inset:0;background:${escapeHtml(story.bg_color || 'linear-gradient(135deg,#1877f2,#7b2ff7)')}"></div>`;

    shell.innerHTML = `
      ${mediaLayer}
      <div style="position:relative;z-index:2;padding:14px;background:linear-gradient(to bottom,rgba(0,0,0,0.65),transparent);display:flex;justify-content:space-between;align-items:center">
        <div style="display:flex;align-items:center;gap:10px">
          <img src="${escapeHtml(story.author_avatar)}" alt="" style="width:40px;height:40px;border-radius:50%;object-fit:cover;object-position:center 20%;border:2px solid #fff">
          <div>
            <strong>${escapeHtml(story.author_name)}</strong>
            <div style="font-size:12px;opacity:0.85">${timeAgo(story.created_at)} · 👁️ ${story.view_count + 1} views</div>
          </div>
        </div>
        <div style="display:flex;gap:6px">
          ${isMine ? `<button type="button" class="dialog-close-btn" id="delete-story-btn" title="Delete story">🗑️</button>` : ''}
          <button type="button" class="dialog-close-btn" data-close-dialog="story-viewer-dialog">✕</button>
        </div>
      </div>

      <div style="position:relative;z-index:2;margin:auto;padding:24px;text-align:center;font-size:22px;font-weight:700;text-shadow:0 2px 10px rgba(0,0,0,0.8)">
        ${escapeHtml(story.caption || '')}
      </div>

      <div style="position:relative;z-index:2;padding:14px;background:linear-gradient(to top,rgba(0,0,0,0.75),transparent);display:flex;justify-content:space-between;align-items:center;gap:8px">
        ${
          !isMine
            ? `<div style="display:flex;gap:8px;margin:0 auto">
                ${['❤️', '🔥', '😂', '😮', '👏']
                  .map(
                    (em) =>
                      `<button type="button" class="emoji-btn" style="font-size:26px" data-story-reply="${story.user_id}" data-story-emoji="${em}">${em}</button>`
                  )
                  .join('')}
              </div>`
            : '<span style="font-size:13px;opacity:0.85;margin:0 auto">Your active 24h story</span>'
        }
      </div>
    `;

    shell.querySelector('#delete-story-btn')?.addEventListener('click', async () => {
      await ApiClient.deleteStory(story.id);
      dlg.close('deleted');
      showToast('Story deleted.');
      await refreshStories();
      if (state.view === 'home') renderHomeView();
    });

    shell.querySelectorAll('[data-story-reply]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const uid = Number(btn.dataset.storyReply);
        const emoji = btn.dataset.storyEmoji;
        await sendChatPayload(uid, { content: `Replied ${emoji} to your story!` });
        showToast(`Sent ${emoji} reply to ${story.author_name}`);
        dlg.close('replied');
      });
    });

    if (!dlg.open) dlg.showModal();
  }

  function openProfileEditModal() {
    document.getElementById('ep-first').value = state.user.first_name || '';
    document.getElementById('ep-last').value = state.user.last_name || '';
    document.getElementById('ep-bio').value = state.user.bio || '';
    document.getElementById('ep-work').value = state.user.work || '';
    document.getElementById('ep-edu').value = state.user.education || '';
    document.getElementById('ep-loc').value = state.user.location || '';
    document.getElementById('ep-rel').value = state.user.relationship_status || '';
    document.getElementById('profile-edit-dialog').showModal();
  }

  function openMediaUploadModal(kind) {
    state.selectedMediaUploadFile = null;
    document.getElementById('mu-kind').value = kind;
    document.getElementById('mu-file-input').value = '';
    document.getElementById('mu-caption').value = '';
    document.getElementById('mu-error').hidden = true;
    document.getElementById('media-upload-title').textContent =
      kind === 'cover' ? 'Update cover photo' : 'Update profile picture';
    const img = document.getElementById('mu-preview-img');
    img.className = kind === 'cover' ? 'cover-shape' : 'avatar-shape';
    img.src = kind === 'cover' ? state.user.cover_url : state.user.avatar_url;
    document.getElementById('media-upload-dialog').showModal();
  }

  function openShareModal(postId) {
    const post = state.posts.find((p) => p.id === Number(postId));
    if (!post) return;
    document.getElementById('share-target-id').value = String(post.id);
    document.getElementById('share-caption-input').value = '';
    document.getElementById('share-preview-card').innerHTML = `
      <div class="shared-post-embed-header">
        <img src="${escapeHtml(post.author_avatar)}" alt="">
        <strong>${escapeHtml(post.author_name)}</strong>
      </div>
      <div class="shared-post-embed-body">${escapeHtml((post.content || 'Media post').slice(0, 160))}</div>
    `;
    document.getElementById('share-post-dialog').showModal();
  }

  async function openArchitectureModal() {
    const dlg = document.getElementById('architecture-dialog');
    const body = document.getElementById('arch-dialog-body');
    body.innerHTML = '<p>Loading runtime architecture telemetry...</p>';
    dlg.showModal();
    try {
      const info = await ApiClient.getArchitectureInfo();
      body.innerHTML = `
        <div style="margin-bottom:14px;font-size:13.5px">
          <div><strong>Course:</strong> ${escapeHtml(info.course)}</div>
          <div><strong>Architecture Style:</strong> ${escapeHtml(info.architectureStyle)}</div>
          <div><strong>SQLite Engine:</strong> <code>${escapeHtml(info.sqliteEngine)}</code> · <strong>Active Online Users:</strong> ${info.onlineUsers}</div>
        </div>
        <div class="arch-stats-grid">
          ${Object.entries(info.tableCounts)
            .map(([k, v]) => `<div class="arch-stat-box"><strong>${v}</strong><span>${escapeHtml(k)}</span></div>`)
            .join('')}
        </div>
        <h2 style="font-size:16px;margin:0 0 10px">8 Design Patterns Implemented in Source Code</h2>
        <div class="pattern-list">
          ${info.patterns
            .map(
              (p) => `
            <div class="pattern-card">
              <strong>${escapeHtml(p.name)}</strong>
              <code>${escapeHtml(p.file)}</code>
              <p>${escapeHtml(p.role)}</p>
            </div>
          `
            )
            .join('')}
        </div>
      `;
    } catch (err) {
      body.innerHTML = `<p class="server-error">${escapeHtml(err.message)}</p>`;
    }
  }

  // ==================== GLOBAL EVENT DELEGATION ====================
  function bindGlobalDelegation() {
    document.addEventListener('click', async (e) => {
      // Navigate to profile
      const profTrigger = e.target.closest('[data-goto-profile]');
      if (profTrigger) {
        closeAllHeaderPopovers();
        loadView('profile', { userId: Number(profTrigger.dataset.gotoProfile) });
        return;
      }

      // Navigate to view
      const viewTrigger = e.target.closest('[data-goto-view]');
      if (viewTrigger) {
        loadView(viewTrigger.dataset.gotoView);
        return;
      }

      // Profile sub-tab
      const profTab = e.target.closest('[data-profile-tab]');
      if (profTab) {
        state.profileTab = profTab.dataset.profileTab;
        renderProfileView();
        return;
      }

      // Feed ranking Strategy Pattern switcher
      const sortBtn = e.target.closest('[data-sort]');
      if (sortBtn) {
        state.feedSort = sortBtn.dataset.sort;
        document.querySelectorAll('.strategy-pill').forEach((p) => p.classList.toggle('active', p === sortBtn));
        await refreshCurrentPostsOnly();
        showToast(`Feed Strategy switched to: ${sortBtn.textContent}`);
        return;
      }

      // Open composer
      const compBtn = e.target.closest('[data-open-composer]');
      if (compBtn) {
        openPostComposerModal(compBtn.dataset.openComposer);
        return;
      }

      // Open story create / view
      if (e.target.closest('[data-open-create-story]')) {
        openCreateStoryModal();
        return;
      }
      const storyBtn = e.target.closest('[data-open-story]');
      if (storyBtn) {
        openStoryViewer(storyBtn.dataset.openStory);
        return;
      }

      // Lightbox image
      const lbEl = e.target.closest('[data-lightbox-src]');
      if (lbEl) {
        document.getElementById('lightbox-img').src = lbEl.dataset.lightboxSrc;
        document.getElementById('lightbox-caption').textContent = lbEl.dataset.lightboxCaption || '';
        document.getElementById('lightbox-dialog').showModal();
        return;
      }

      // Post ••• menu
      const menuBtn = e.target.closest('[data-toggle-post-menu]');
      if (menuBtn) {
        const menu = document.getElementById(`post-menu-${menuBtn.dataset.togglePostMenu}`);
        if (menu) menu.hidden = !menu.hidden;
        return;
      }

      // Save post
      const saveBtn = e.target.closest('[data-save-post]');
      if (saveBtn) {
        const pid = Number(saveBtn.dataset.savePost);
        const res = await ApiClient.toggleSavePost(pid);
        showToast(res.isSaved ? 'Saved post 🔖' : 'Removed from Saved');
        await refreshCurrentPostsOnly();
        return;
      }

      // Edit post
      const editBtn = e.target.closest('[data-edit-post]');
      if (editBtn) {
        const post = state.posts.find((p) => p.id === Number(editBtn.dataset.editPost));
        if (post) openPostComposerModal('text', post);
        return;
      }

      // Delete post
      const delBtn = e.target.closest('[data-delete-post]');
      if (delBtn) {
        const pid = Number(delBtn.dataset.deletePost);
        await ApiClient.deletePost(pid);
        showToast('Post deleted.');
        await refreshCurrentPostsOnly();
        return;
      }

      // Share post
      const shareBtn = e.target.closest('[data-open-share]');
      if (shareBtn) {
        openShareModal(shareBtn.dataset.openShare);
        return;
      }

      // React to post
      const reactBtn = e.target.closest('[data-react-post]');
      if (reactBtn) {
        const pid = Number(reactBtn.dataset.reactPost);
        const rType = reactBtn.dataset.reactType;
        try {
          await ApiClient.reactPost(pid, rType);
          await refreshCurrentPostsOnly();
        } catch (err) {
          showToast(err.message);
        }
        return;
      }

      // Focus comment input
      const focusComment = e.target.closest('[data-focus-comment]');
      if (focusComment) {
        document.getElementById(`comment-input-${focusComment.dataset.focusComment}`)?.focus();
        return;
      }

      // Quick emoji into comment
      const quickEmComment = e.target.closest('[data-quick-emoji-comment]');
      if (quickEmComment) {
        const inp = document.getElementById(`comment-input-${quickEmComment.dataset.quickEmojiComment}`);
        if (inp) {
          inp.value += ' ❤️';
          inp.focus();
        }
        return;
      }

      // Like / Delete comment
      const likeComment = e.target.closest('[data-like-comment]');
      if (likeComment) {
        await ApiClient.toggleCommentLike(likeComment.dataset.likeComment);
        await refreshCurrentPostsOnly();
        return;
      }
      const delComment = e.target.closest('[data-delete-comment]');
      if (delComment) {
        await ApiClient.deleteComment(delComment.dataset.deleteComment);
        await refreshCurrentPostsOnly();
        return;
      }

      // Friends actions
      const addFriend = e.target.closest('[data-add-friend]');
      if (addFriend) {
        await ApiClient.sendFriendRequest(addFriend.dataset.addFriend);
        showToast('Friend request sent! 👥');
        await refreshFriends();
        if (state.view === 'friends') renderFriendsView();
        else if (state.view === 'profile') loadView('profile', { userId: state.profileUserId });
        return;
      }
      const acceptFriend = e.target.closest('[data-accept-friend]');
      if (acceptFriend) {
        await ApiClient.acceptFriendRequest(acceptFriend.dataset.acceptFriend);
        showToast('Friend request accepted! 🎉');
        await refreshFriends();
        if (state.view === 'friends') renderFriendsView();
        else if (state.view === 'home') renderRightSidebar();
        else if (state.view === 'profile') loadView('profile', { userId: state.profileUserId });
        return;
      }
      const remFriend = e.target.closest('[data-remove-friend]');
      if (remFriend) {
        await ApiClient.removeFriend(remFriend.dataset.removeFriend);
        showToast('Updated friendship status.');
        await refreshFriends();
        if (state.view === 'friends') renderFriendsView();
        else if (state.view === 'home') renderRightSidebar();
        else if (state.view === 'profile') loadView('profile', { userId: state.profileUserId });
        return;
      }

      // Open floating chat popup
      const openChat = e.target.closest('[data-open-chat]');
      if (openChat) {
        closeAllHeaderPopovers();
        if (state.view === 'messenger') {
          loadView('messenger', { peerId: Number(openChat.dataset.openChat) });
        } else {
          openFloatingChat(Number(openChat.dataset.openChat));
        }
        return;
      }

      // Select peer in full Messenger
      const selPeer = e.target.closest('[data-select-messenger-peer]');
      if (selPeer) {
        const pid = Number(selPeer.dataset.selectMessengerPeer);
        state.activeMessengerPeerId = pid;
        const msgRes = await ApiClient.getMessages(pid);
        state.activeMessengerMessages = msgRes.messages || [];
        await refreshConversations();
        renderFullMessengerView();
        return;
      }

      // Floating chat window actions
      const minChat = e.target.closest('[data-toggle-min-chat]');
      if (minChat) {
        const win = state.openChats.find((c) => c.peer.id === Number(minChat.dataset.toggleMinChat));
        if (win) {
          win.minimized = !win.minimized;
          renderChatDock();
        }
        return;
      }
      const closeChat = e.target.closest('[data-close-chat]');
      if (closeChat) {
        const pid = Number(closeChat.dataset.closeChat);
        state.openChats = state.openChats.filter((c) => c.peer.id !== pid);
        renderChatDock();
        return;
      }
      const emojiChat = e.target.closest('[data-chat-emoji-toggle]');
      if (emojiChat) {
        const win = state.openChats.find((c) => c.peer.id === Number(emojiChat.dataset.chatEmojiToggle));
        if (win) {
          win.emojiOpen = !win.emojiOpen;
          const panel = document.querySelector(`[data-chat-emoji-panel="${win.peer.id}"]`);
          if (panel) panel.hidden = !win.emojiOpen;
        }
        return;
      }
      const thumbsChat = e.target.closest('[data-chat-thumbs]');
      if (thumbsChat) {
        await sendChatPayload(Number(thumbsChat.dataset.chatThumbs), { content: '👍', msgType: 'emoji' });
        return;
      }

      // React to chat message (cycles quick reactions or toggles ❤️)
      const reactMsg = e.target.closest('[data-react-msg]');
      if (reactMsg) {
        const mid = Number(reactMsg.dataset.reactMsg);
        const res = await ApiClient.reactMessage(mid, '❤️').catch(() => null);
        if (res?.message && (!state.socket || !state.socket.connected)) {
          const updated = res.message;
          const pid = updated.sender_id === state.user.id ? updated.receiver_id : updated.sender_id;
          const openWin = state.openChats.find((c) => c.peer.id === pid);
          if (openWin) {
            openWin.messages = openWin.messages.map((m) => (m.id === updated.id ? updated : m));
            renderChatDock();
          }
          if (state.view === 'messenger' && state.activeMessengerPeerId === pid) {
            state.activeMessengerMessages = state.activeMessengerMessages.map((m) =>
              m.id === updated.id ? updated : m
            );
            renderFullMessengerMessages();
          }
        }
        return;
      }

      // Start Voice / Video Call
      const voiceBtn = e.target.closest('[data-call-voice]');
      if (voiceBtn) {
        const peer = findUserObj(Number(voiceBtn.dataset.callVoice));
        if (peer) WebRTCFacade.startCall(peer, 'voice');
        return;
      }
      const videoBtn = e.target.closest('[data-call-video]');
      if (videoBtn) {
        const peer = findUserObj(Number(videoBtn.dataset.callVideo));
        if (peer) WebRTCFacade.startCall(peer, 'video');
        return;
      }

      // Click notification item
      const notifBtn = e.target.closest('[data-open-notif]');
      if (notifBtn) {
        const nid = Number(notifBtn.dataset.openNotif);
        const type = notifBtn.dataset.notifType;
        const actorId = Number(notifBtn.dataset.notifActor);
        await ApiClient.markNotifRead(nid).catch(() => {});
        closeAllHeaderPopovers();
        await refreshNotifications();
        if (type === 'friend_request' || type === 'friend_accept') {
          loadView('friends');
        } else if (actorId) {
          loadView('profile', { userId: actorId });
        }
      }
    });

    // Submit comments & floating chat forms
    document.addEventListener('submit', async (e) => {
      const commentForm = e.target.closest('[data-comment-form]');
      if (commentForm) {
        e.preventDefault();
        const pid = Number(commentForm.dataset.commentForm);
        const input = document.getElementById(`comment-input-${pid}`);
        const text = input?.value.trim();
        if (!text) return;
        input.value = '';
        try {
          await ApiClient.addComment(pid, text);
          await refreshCurrentPostsOnly();
        } catch (err) {
          showToast(err.message);
        }
        return;
      }

      const chatForm = e.target.closest('[data-chat-form]');
      if (chatForm) {
        e.preventDefault();
        const pid = Number(chatForm.dataset.chatForm);
        const input = chatForm.querySelector(`[data-chat-input="${pid}"]`);
        const text = input?.value.trim();
        if (!text) return;
        input.value = '';
        await sendChatPayload(pid, { content: text });
      }
    });

    // Typing indicator inside floating chat popups
    document.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-chat-input]');
      if (inp) emitTyping(Number(inp.dataset.chatInput));
    });
    // Refresh active chat thread after serverless call log
    window.addEventListener('fb:refresh-chat', async (ev) => {
      const pid = Number(ev.detail?.peerId);
      if (!pid) return;
      const res = await ApiClient.getMessages(pid).catch(() => null);
      if (!res) return;
      const openWin = state.openChats.find((c) => c.peer.id === pid);
      if (openWin) {
        openWin.messages = res.messages;
        renderChatDock();
      }
      if (state.view === 'messenger' && state.activeMessengerPeerId === pid) {
        state.activeMessengerMessages = res.messages;
        renderFullMessengerMessages();
      }
    });
  }

  function findUserObj(uid) {
    return (
      state.contacts.find((c) => c.id === uid) ||
      state.friendsData.allContacts?.find((c) => c.id === uid) ||
      state.friendsData.friends?.find((c) => c.id === uid) ||
      state.openChats.find((c) => c.peer.id === uid)?.peer ||
      (state.profileData?.user?.id === uid ? state.profileData.user : null)
    );
  }

  boot();
})();
