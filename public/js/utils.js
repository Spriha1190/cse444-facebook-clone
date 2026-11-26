/**
 * Client Utilities:
 * - XSS-safe HTML escaping & Sanitizer API wrapper (setHTML + fallback)
 * - Facebook 7 Reactions & categorized Emoji catalog
 * - Native <dialog closedby> progressive fallback & returnValue reset
 * - :user-invalid ARIA sync & fallback
 * - 3-state Dark Mode controller (Light / Dark / System) with storage sync
 * - Synthesized Web Audio ringtone & message chime
 */
window.FBUtils = (() => {
  const REACTIONS = [
    { key: 'like', emoji: '👍', label: 'Like' },
    { key: 'love', emoji: '❤️', label: 'Love' },
    { key: 'care', emoji: '🤗', label: 'Care' },
    { key: 'haha', emoji: '😆', label: 'Haha' },
    { key: 'wow', emoji: '😮', label: 'Wow' },
    { key: 'sad', emoji: '😢', label: 'Sad' },
    { key: 'angry', emoji: '😠', label: 'Angry' },
  ];

  const REACTION_MAP = Object.fromEntries(REACTIONS.map((r) => [r.key, r]));

  const FEELINGS = [
    'feeling happy 😊',
    'feeling excited 🎉',
    'feeling loved ❤️',
    'feeling grateful 🙏',
    'coding CSE444 💻',
    'studying 📚',
    'drinking coffee ☕',
    'celebrating 🥳',
    'traveling ✈️',
    'listening to music 🎧',
  ];

  const EMOJI_CATEGORIES = {
    '😀': [
      '😀','😃','😄','😁','😆','😅','🤣','😂','🙂','😉','😊','😇','🥰','😍','🤩','😘',
      '😋','😛','😜','🤪','😎','🤓','🧐','🥳','😏','😒','😔','😢','😭','😤','😠','🤯',
      '😳','🥺','😱','😴','🤔','🤗','🤭','🤫','🫡','🫶','✨','🔥'
    ],
    '👍': [
      '👍','👎','👏','🙌','🤝','🙏','✌️','🤞','🤟','🤘','👌','🤌','👋','🤚','🖐️','✋',
      '💪','🫀','🧠','👀','🎉','🎊','🎈','🎁','🏆','🥇','🎯','🚀','⚡','💡','📸','🎬'
    ],
    '❤️': [
      '❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❤️‍🔥','💖','💘','💝','💞','💕',
      '🌹','🌸','🌺','🌻','🌷','💐','☀️','🌙','⭐','🌈','🌊','🦋','🕊️','🍀','👑','💎'
    ],
    '🍕': [
      '☕','🍵','🧋','🍕','🍔','🍟','🌮','🍜','🍣','🍩','🍪','🎂','🍰','🧁','🍫','🍦',
      '🍓','🍉','🥭','🍎','🥑','🍿','🥤','🥂','🎓','💻','📱','📚','📝','🎵','🎧','🎮'
    ],
  };

  function escapeHtml(str = '') {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeFormatText(str = '') {
    const escaped = escapeHtml(str);
    return escaped.replace(/(^|\s)(#[A-Za-z0-9_]+)/g, '$1<span class="post-hashtag">$2</span>');
  }

  /**
   * Uses native Sanitizer API Element.prototype.setHTML when available,
   * with strict safe text/allowlist fallback for older browsers.
   */
  function safeSetFormattedText(el, rawText) {
    const html = safeFormatText(rawText);
    if ('setHTML' in Element.prototype) {
      el.setHTML(html, { sanitizer: { elements: ['span', 'br'], attributes: ['class'] } });
    } else {
      el.innerHTML = html;
    }
  }

  function isEmojiOnly(str = '') {
    const trimmed = String(str).trim();
    if (!trimmed || trimmed.length > 14) return false;
    return /^[\p{Emoji}\p{Emoji_Component}\u200d\ufe0f\s]+$/u.test(trimmed) && !/[0-9A-Za-z]/.test(trimmed);
  }

  function timeAgo(isoStr) {
    if (!isoStr) return '';
    const normalized = isoStr.includes('T') ? isoStr : isoStr.replace(' ', 'T') + 'Z';
    const diffMs = Date.now() - new Date(normalized).getTime();
    const sec = Math.max(0, Math.floor(diffMs / 1000));
    if (sec < 45) return 'Just now';
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h`;
    const days = Math.floor(hr / 24);
    if (days < 7) return `${days}d`;
    return new Date(normalized).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function formatTimer(seconds) {
    const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
    const secs = String(seconds % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  }

  function showToast(message, duration = 3200) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s';
      setTimeout(() => toast.remove(), 220);
    }, duration);
  }

  function renderEmojiPicker(container, onPick) {
    const catKeys = Object.keys(EMOJI_CATEGORIES);
    let activeCat = catKeys[0];

    const paint = () => {
      container.innerHTML = `
        <div class="emoji-cats">
          ${catKeys
            .map(
              (c) =>
                `<button type="button" class="emoji-cat-btn ${c === activeCat ? 'active' : ''}" data-cat="${c}">${c}</button>`
            )
            .join('')}
        </div>
        <div class="emoji-grid">
          ${EMOJI_CATEGORIES[activeCat]
            .map((e) => `<button type="button" class="emoji-btn" data-emoji="${e}">${e}</button>`)
            .join('')}
        </div>
      `;
    };

    paint();
    container.onclick = (e) => {
      const catBtn = e.target.closest('.emoji-cat-btn');
      if (catBtn) {
        activeCat = catBtn.dataset.cat;
        paint();
        return;
      }
      const emBtn = e.target.closest('.emoji-btn');
      if (emBtn) {
        onPick(emBtn.dataset.emoji);
      }
    };
  }

  /**
   * Native <dialog> progressive enhancements (per modern-web-guidance):
   * - Reset dialog.returnValue on close
   * - Pointerdown/pointerup outside-backdrop fallback when closedBy is unsupported
   */
  function initDialogEnhancements() {
    document.querySelectorAll('dialog').forEach((dialog) => {
      dialog.addEventListener('close', () => {
        dialog.returnValue = '';
      });
    });

    document.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-close-dialog]');
      if (closeBtn) {
        const dlg = document.getElementById(closeBtn.dataset.closeDialog);
        if (dlg && dlg.open) dlg.close('close');
      }
    });

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e, dialog) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', (e) => {
          pressedOutside = outside(e, dialog);
        });
        dialog.addEventListener('pointerup', (e) => {
          if (pressedOutside && outside(e, dialog)) dialog.close('backdrop');
        });
      });
    }
  }

  /**
   * Sync aria-invalid and aria-describedby with :user-invalid (and WeakMap fallback)
   */
  function initFormValidationA11y() {
    const linkError = (el, shown) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
      else el.removeAttribute('aria-describedby');
    };

    const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
    const dirtyState = new WeakMap();

    const syncField = (el, forceShow = false) => {
      if (!el?.matches?.('input, select, textarea')) return;
      let isInvalid = false;
      if (supportsUserInvalid) {
        isInvalid = el.matches(':user-invalid') || (forceShow && !el.validity.valid);
        if (forceShow && !el.validity.valid) el.classList.add('user-invalid-fallback');
        else if (el.validity.valid) el.classList.remove('user-invalid-fallback');
      } else {
        const state = dirtyState.get(el) || { interacted: false, blurred: false };
        isInvalid = (forceShow || (state.interacted && state.blurred)) && !el.validity.valid;
        el.classList.toggle('user-invalid-fallback', isInvalid);
      }
      el.setAttribute('aria-invalid', isInvalid ? 'true' : 'false');
      linkError(el, isInvalid);
    };

    document.querySelectorAll('input, select, textarea').forEach((el) => {
      if (!el.hasAttribute('aria-invalid')) el.setAttribute('aria-invalid', 'false');
    });

    document.addEventListener(
      'blur',
      (e) => {
        const s = dirtyState.get(e.target) || { interacted: false, blurred: false };
        s.blurred = true;
        dirtyState.set(e.target, s);
        syncField(e.target);
      },
      true
    );
    document.addEventListener('input', (e) => {
      const s = dirtyState.get(e.target) || { interacted: false, blurred: false };
      s.interacted = true;
      dirtyState.set(e.target, s);
      syncField(e.target);
    });
    document.addEventListener('invalid', (e) => syncField(e.target, true), true);

    // Show/hide password toggles
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-toggle-pw]');
      if (!btn) return;
      const input = document.getElementById(btn.dataset.togglePw);
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      btn.textContent = showing ? '👁️' : '🙈';
    });
  }

  /**
   * 3-state Dark Mode settings controller (System / Light / Dark)
   */
  function initThemeController() {
    const meta = document.querySelector('meta[name="color-scheme"]');
    const getStored = () => {
      try {
        return localStorage.getItem('color-scheme');
      } catch (_) {
        return null;
      }
    };

    const applyChoice = (choice, persist = true) => {
      const value = choice === 'light' || choice === 'dark' ? choice : 'light dark';
      if (meta) meta.setAttribute('content', value);
      document.documentElement.style.colorScheme = value === 'light dark' ? '' : value;
      if (persist) {
        try {
          if (value === 'light dark') localStorage.removeItem('color-scheme');
          else localStorage.setItem('color-scheme', value);
        } catch (_) {}
      }
      const activeKey = value === 'light dark' ? 'system' : value;
      document.querySelectorAll('.theme-opt').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.themeChoice === activeKey);
      });
    };

    applyChoice(getStored() || 'system', false);

    document.querySelectorAll('.theme-opt').forEach((btn) => {
      btn.addEventListener('click', () => applyChoice(btn.dataset.themeChoice, true));
    });

    window.addEventListener('storage', (e) => {
      if (e.key === 'color-scheme') applyChoice(e.newValue || 'system', false);
    });
  }

  // Synthesized Web Audio ringtone & subtle message ping
  const SoundFX = (() => {
    let ctx = null;
    let ringInterval = null;

    const getCtx = () => {
      if (!ctx && (window.AudioContext || window.webkitAudioContext)) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    };

    const beep = (freq, dur, vol = 0.06) => {
      try {
        const audio = getCtx();
        if (!audio) return;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(vol, audio.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
        osc.connect(gain);
        gain.connect(audio.destination);
        osc.start();
        osc.stop(audio.currentTime + dur);
      } catch (_) {}
    };

    return {
      playMessageChime() {
        beep(880, 0.12, 0.04);
        setTimeout(() => beep(1174, 0.14, 0.03), 90);
      },
      startRingtone() {
        this.stopRingtone();
        const burst = () => {
          beep(440, 0.25, 0.05);
          setTimeout(() => beep(554, 0.25, 0.05), 260);
        };
        burst();
        ringInterval = setInterval(burst, 1900);
      },
      stopRingtone() {
        if (ringInterval) {
          clearInterval(ringInterval);
          ringInterval = null;
        }
      },
    };
  })();

  return {
    REACTIONS,
    REACTION_MAP,
    FEELINGS,
    EMOJI_CATEGORIES,
    escapeHtml,
    safeFormatText,
    safeSetFormattedText,
    isEmojiOnly,
    timeAgo,
    formatTimer,
    showToast,
    renderEmojiPicker,
    initDialogEnhancements,
    initFormValidationA11y,
    initThemeController,
    SoundFX,
  };
})();
