/**
 * Facade Pattern (WebRTCFacade):
 * Encapsulates RTCPeerConnection, ICE candidate queuing, Socket.IO call signaling,
 * screen sharing, and graceful synthetic Canvas+Audio fallback when no physical
 * webcam/microphone hardware is present.
 */
window.WebRTCFacade = (() => {
  const ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  let socket = null;
  let currentUser = null;
  let pc = null;
  let localStream = null;
  let remoteStream = null;
  let syntheticStopper = null;
  let pendingIce = [];
  let timerInterval = null;
  let callSeconds = 0;
  let isSoloDemo = false;

  let activeCall = null; // { callId, peer, callType, direction, connected }
  let audioEnabled = true;
  let videoEnabled = true;

  const dom = {};

  function cacheDom() {
    dom.dialog = document.getElementById('call-dialog');
    dom.videoLayer = document.getElementById('call-video-layer');
    dom.remoteVideo = document.getElementById('remote-video');
    dom.localVideo = document.getElementById('local-video');
    dom.remoteAudio = document.getElementById('remote-audio');
    dom.modePill = document.getElementById('call-mode-pill');
    dom.timer = document.getElementById('call-timer');
    dom.avatarStage = document.getElementById('call-avatar-stage');
    dom.peerAvatar = document.getElementById('call-peer-avatar');
    dom.peerName = document.getElementById('call-peer-name');
    dom.statusText = document.getElementById('call-status-text');
    dom.hwNote = document.getElementById('call-hardware-note');
    dom.incomingCtrls = document.getElementById('call-incoming-controls');
    dom.activeCtrls = document.getElementById('call-active-controls');
    dom.acceptBtn = document.getElementById('call-accept-btn');
    dom.declineBtn = document.getElementById('call-decline-btn');
    dom.endBtn = document.getElementById('call-end-btn');
    dom.micBtn = document.getElementById('call-toggle-mic-btn');
    dom.camBtn = document.getElementById('call-toggle-cam-btn');
    dom.screenBtn = document.getElementById('call-screen-btn');
    dom.soloBtn = document.getElementById('call-solo-preview-btn');
  }

  /**
   * Builds a live animated Canvas video + Web Audio silent/soft synthetic stream
   * if camera/mic hardware is missing or blocked (so classroom/lab demos never crash).
   */
  function createSyntheticMediaStream(user, wantVideo) {
    const tracks = [];
    let rafId = null;
    let audioCtx = null;

    if (wantVideo) {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      const avatarImg = new Image();
      avatarImg.crossOrigin = 'anonymous';
      avatarImg.src = user?.avatar_url || '/assets/avatar-default.svg';

      let phase = 0;
      const draw = () => {
        phase += 0.04;
        const grad = ctx.createLinearGradient(0, 0, 640, 480);
        grad.addColorStop(0, '#0f172a');
        grad.addColorStop(0.5, '#1e3a8a');
        grad.addColorStop(1, '#1877f2');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 640, 480);

        // Animated pulse waves
        for (let i = 0; i < 3; i++) {
          const r = 74 + ((phase * 26 + i * 28) % 86);
          ctx.beginPath();
          ctx.arc(320, 165, r, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255,255,255,${Math.max(0, 0.45 - (r - 74) / 180)})`;
          ctx.lineWidth = 3;
          ctx.stroke();
        }

        // Circular avatar
        ctx.save();
        ctx.beginPath();
        ctx.arc(320, 165, 72, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        if (avatarImg.complete && avatarImg.naturalWidth > 0) {
          ctx.drawImage(avatarImg, 248, 93, 144, 144);
        } else {
          ctx.fillStyle = '#3b82f6';
          ctx.fillRect(248, 93, 144, 144);
        }
        ctx.restore();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(320, 165, 72, 0, Math.PI * 2);
        ctx.stroke();

        // Waveform bars
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        for (let b = -6; b <= 6; b++) {
          const h = 10 + Math.abs(Math.sin(phase * 2.2 + b * 0.7)) * 24;
          ctx.fillRect(320 + b * 14 - 4, 276 - h / 2, 8, h);
        }

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 24px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(user?.full_name || 'Live Caller', 320, 326);
        ctx.font = '14px Segoe UI, sans-serif';
        ctx.fillStyle = '#bfdbfe';
        ctx.fillText('Live WebRTC Demo Camera Stream', 320, 352);

        rafId = requestAnimationFrame(draw);
      };
      draw();
      const vStream = canvas.captureStream(24);
      vStream.getVideoTracks().forEach((t) => tracks.push(t));
    }

    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const dest = audioCtx.createMediaStreamDestination();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      gain.gain.value = 0.0001; // silent valid audio track for WebRTC negotiation
      osc.connect(gain);
      gain.connect(dest);
      osc.start();
      dest.stream.getAudioTracks().forEach((t) => tracks.push(t));
    } catch (_) {}

    return {
      stream: new MediaStream(tracks),
      stop: () => {
        if (rafId) cancelAnimationFrame(rafId);
        if (audioCtx) audioCtx.close().catch(() => {});
      },
    };
  }

  async function acquireLocalMedia(callType) {
    const wantVideo = callType === 'video';
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const realStream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: wantVideo ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false,
        });
        dom.hwNote.hidden = true;
        return realStream;
      } catch (_err) {
        // Graceful fallback to synthetic WebRTC stream
      }
    }

    const synth = createSyntheticMediaStream(currentUser, wantVideo);
    syntheticStopper = synth.stop;
    dom.hwNote.textContent = 'Using live demo camera/audio stream (no physical webcam/mic permission required)';
    dom.hwNote.hidden = false;
    return synth.stream;
  }

  function startTimer() {
    stopTimer();
    callSeconds = 0;
    dom.timer.textContent = '00:00';
    timerInterval = setInterval(() => {
      callSeconds += 1;
      dom.timer.textContent = FBUtils.formatTimer(callSeconds);
    }, 1000);
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function updateMediaButtons() {
    dom.micBtn.classList.toggle('muted', !audioEnabled);
    dom.micBtn.innerHTML = audioEnabled ? '<span>🎙️</span><small>Mic On</small>' : '<span>🔇</span><small>Muted</small>';
    dom.camBtn.classList.toggle('muted', !videoEnabled);
    dom.camBtn.innerHTML = videoEnabled ? '<span>📹</span><small>Cam On</small>' : '<span>🚫</span><small>Cam Off</small>';
    dom.camBtn.hidden = activeCall?.callType !== 'video';
    dom.screenBtn.hidden = activeCall?.callType !== 'video';
  }

  function openCallModal({ peer, callType, direction, status }) {
    dom.modePill.textContent = callType === 'video' ? '📹 Video Call' : '📞 Voice Call';
    dom.peerAvatar.src = peer.avatar_url || '/assets/avatar-default.svg';
    dom.peerName.textContent = peer.full_name || 'Contact';
    dom.statusText.textContent = status;
    dom.timer.textContent = '00:00';
    dom.hwNote.hidden = true;
    dom.videoLayer.classList.remove('active');
    dom.avatarStage.hidden = false;
    dom.incomingCtrls.hidden = direction !== 'incoming';
    dom.activeCtrls.hidden = direction === 'incoming';
    dom.soloBtn.hidden = true;
    audioEnabled = true;
    videoEnabled = callType === 'video';
    updateMediaButtons();

    if (!dom.dialog.open) {
      dom.dialog.showModal();
    }
  }

  function setupPeerConnection() {
    pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    remoteStream = new MediaStream();
    dom.remoteVideo.srcObject = remoteStream;
    dom.remoteAudio.srcObject = remoteStream;

    if (localStream) {
      localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    }

    pc.ontrack = (event) => {
      event.streams[0]?.getTracks().forEach((track) => remoteStream.addTrack(track));
      if (activeCall?.callType === 'video') {
        dom.videoLayer.classList.add('active');
        dom.avatarStage.hidden = true;
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && activeCall) {
        socket.emit('call:ice-candidate', {
          toUserId: activeCall.peer.id,
          callId: activeCall.callId,
          candidate: event.candidate,
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (!pc) return;
      if (pc.connectionState === 'connected') {
        dom.statusText.textContent = 'Connected';
        if (activeCall) activeCall.connected = true;
        if (!timerInterval) startTimer();
      } else if (pc.connectionState === 'failed') {
        dom.statusText.textContent = 'Connection lost';
      }
    };
  }

  async function flushIceQueue() {
    if (!pc || !pc.remoteDescription) return;
    while (pendingIce.length) {
      const cand = pendingIce.shift();
      await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
    }
  }

  function cleanupCallUI() {
    FBUtils.SoundFX.stopRingtone();
    stopTimer();
    isSoloDemo = false;
    pendingIce = [];

    if (pc) {
      pc.close();
      pc = null;
    }
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }
    if (syntheticStopper) {
      syntheticStopper();
      syntheticStopper = null;
    }
    if (dom.localVideo) dom.localVideo.srcObject = null;
    if (dom.remoteVideo) dom.remoteVideo.srcObject = null;
    if (dom.remoteAudio) dom.remoteAudio.srcObject = null;
    if (dom.videoLayer) dom.videoLayer.classList.remove('active');
    if (dom.avatarStage) dom.avatarStage.hidden = false;
    if (dom.dialog?.open) dom.dialog.close('ended');
    activeCall = null;
  }

  async function startCall(peer, callType = 'voice') {
    if (activeCall) {
      FBUtils.showToast('You already have an active call.');
      return;
    }
    activeCall = { callId: null, peer, callType, direction: 'outgoing', connected: false };
    openCallModal({ peer, callType, direction: 'outgoing', status: 'Calling...' });
    FBUtils.SoundFX.startRingtone();

    localStream = await acquireLocalMedia(callType);
    if (callType === 'video') {
      dom.localVideo.srcObject = localStream;
    }

    if (socket && socket.connected) {
      socket.emit('call:initiate', { toUserId: peer.id, callType });
    } else {
      // Serverless / HTTP-polling fallback (e.g. Vercel): enable Demo Connect immediately
      dom.statusText.textContent = 'Ready — click Demo Connect to start live call preview';
      dom.soloBtn.hidden = false;
    }
  }

  async function acceptIncomingCall() {
    if (!activeCall) return;
    FBUtils.SoundFX.stopRingtone();
    dom.incomingCtrls.hidden = true;
    dom.activeCtrls.hidden = false;
    dom.statusText.textContent = 'Connecting...';
    updateMediaButtons();

    localStream = await acquireLocalMedia(activeCall.callType);
    if (activeCall.callType === 'video') {
      dom.localVideo.srcObject = localStream;
    }
    setupPeerConnection();

    socket.emit('call:accept', {
      toUserId: activeCall.peer.id,
      callId: activeCall.callId,
    });
    startTimer();
    activeCall.connected = true;
  }

  function declineIncomingCall() {
    if (!activeCall) return;
    socket.emit('call:decline', {
      toUserId: activeCall.peer.id,
      callId: activeCall.callId,
    });
    cleanupCallUI();
  }

  async function endCall() {
    if (!activeCall) {
      cleanupCallUI();
      return;
    }
    const peerId = activeCall.peer.id;
    const callId = activeCall.callId;
    const callType = activeCall.callType;
    const dur = callSeconds;
    const solo = isSoloDemo;

    if (solo || !socket || !socket.connected) {
      await ApiClient.logCall({
        peerId,
        callType,
        status: dur > 0 ? 'ended' : 'missed',
        durationSeconds: dur,
      }).catch(() => {});
      window.dispatchEvent(new CustomEvent('fb:refresh-chat', { detail: { peerId } }));
    } else if (callId) {
      socket.emit('call:end', {
        toUserId: peerId,
        callId,
        durationSeconds: dur,
      });
    }
    cleanupCallUI();
  }

  async function activateSoloDemoPreview() {
    if (!activeCall) return;
    FBUtils.SoundFX.stopRingtone();
    isSoloDemo = true;
    activeCall.connected = true;
    dom.soloBtn.hidden = true;
    dom.statusText.textContent = 'Connected (Solo Demo Preview)';
    startTimer();

    if (activeCall.callType === 'video') {
      const peerSynth = createSyntheticMediaStream(activeCall.peer, true);
      const prevStop = syntheticStopper;
      syntheticStopper = () => {
        if (prevStop) prevStop();
        peerSynth.stop();
      };
      dom.remoteVideo.srcObject = peerSynth.stream;
      dom.videoLayer.classList.add('active');
      dom.avatarStage.hidden = true;
    }
    FBUtils.showToast('Solo demo call connected! Open a 2nd demo tab for live 2-way WebRTC.');
  }

  function toggleMic() {
    audioEnabled = !audioEnabled;
    if (localStream) {
      localStream.getAudioTracks().forEach((t) => {
        t.enabled = audioEnabled;
      });
    }
    updateMediaButtons();
    if (activeCall?.callId) {
      socket.emit('call:toggle-media', {
        toUserId: activeCall.peer.id,
        callId: activeCall.callId,
        audioEnabled,
        videoEnabled,
      });
    }
  }

  function toggleCam() {
    videoEnabled = !videoEnabled;
    if (localStream) {
      localStream.getVideoTracks().forEach((t) => {
        t.enabled = videoEnabled;
      });
    }
    updateMediaButtons();
    if (activeCall?.callId) {
      socket.emit('call:toggle-media', {
        toUserId: activeCall.peer.id,
        callId: activeCall.callId,
        audioEnabled,
        videoEnabled,
      });
    }
  }

  async function toggleScreenShare() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      FBUtils.showToast('Screen sharing is not supported in this browser.');
      return;
    }
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenStream.getVideoTracks()[0];
      const sender = pc?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) await sender.replaceTrack(screenTrack);
      dom.localVideo.srcObject = screenStream;
      screenTrack.onended = () => {
        const origTrack = localStream?.getVideoTracks()[0];
        if (sender && origTrack) sender.replaceTrack(origTrack);
        if (localStream) dom.localVideo.srcObject = localStream;
      };
      FBUtils.showToast('Screen sharing started');
    } catch (_) {
      FBUtils.showToast('Screen sharing cancelled.');
    }
  }

  function bindSocketEvents() {
    socket.on('call:created', ({ callId, peerOnline }) => {
      if (!activeCall) return;
      activeCall.callId = callId;
      if (peerOnline) {
        dom.statusText.textContent = 'Ringing...';
      } else {
        dom.statusText.textContent = 'User is offline — open 2nd Demo Window or click Demo Connect';
        dom.soloBtn.hidden = false;
      }
    });

    socket.on('call:incoming', ({ callId, callType, caller }) => {
      if (activeCall) {
        socket.emit('call:decline', { toUserId: caller.id, callId, reason: 'busy' });
        return;
      }
      activeCall = { callId, peer: caller, callType, direction: 'incoming', connected: false };
      openCallModal({
        peer: caller,
        callType,
        direction: 'incoming',
        status: `Incoming ${callType === 'video' ? 'Video' : 'Voice'} Call...`,
      });
      FBUtils.SoundFX.startRingtone();
    });

    socket.on('call:accepted', async ({ callId }) => {
      if (!activeCall || activeCall.callId !== callId) return;
      FBUtils.SoundFX.stopRingtone();
      dom.soloBtn.hidden = true;
      dom.statusText.textContent = 'Connecting WebRTC...';
      setupPeerConnection();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('call:offer', {
        toUserId: activeCall.peer.id,
        callId,
        sdp: pc.localDescription,
      });
      startTimer();
      activeCall.connected = true;
      if (activeCall.callType === 'video') {
        dom.videoLayer.classList.add('active');
        dom.avatarStage.hidden = true;
      }
    });

    socket.on('call:offer', async ({ callId, sdp }) => {
      if (!activeCall || activeCall.callId !== callId) return;
      if (!pc) setupPeerConnection();
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      await flushIceQueue();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('call:answer', {
        toUserId: activeCall.peer.id,
        callId,
        sdp: pc.localDescription,
      });
      if (activeCall.callType === 'video') {
        dom.videoLayer.classList.add('active');
        dom.avatarStage.hidden = true;
      }
    });

    socket.on('call:answer', async ({ callId, sdp }) => {
      if (!activeCall || activeCall.callId !== callId || !pc) return;
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      await flushIceQueue();
      dom.statusText.textContent = 'Connected';
    });

    socket.on('call:ice-candidate', async ({ callId, candidate }) => {
      if (!activeCall || activeCall.callId !== callId || !candidate) return;
      if (pc && pc.remoteDescription) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      } else {
        pendingIce.push(candidate);
      }
    });

    socket.on('call:declined', () => {
      FBUtils.showToast('Call was declined.');
      cleanupCallUI();
    });

    socket.on('call:ended', () => {
      FBUtils.showToast('Call ended.');
      cleanupCallUI();
    });

    socket.on('call:toggle-media', ({ audioEnabled: peerAud, videoEnabled: peerVid }) => {
      if (!activeCall) return;
      if (!peerAud) FBUtils.showToast(`${activeCall.peer.full_name} muted their microphone`);
      else if (activeCall.callType === 'video' && !peerVid) {
        FBUtils.showToast(`${activeCall.peer.full_name} turned off their camera`);
      }
    });
  }

  let controlsBound = false;

  function init(socketInstance, user) {
    socket = socketInstance;
    currentUser = user;
    cacheDom();

    if (!controlsBound) {
      controlsBound = true;
      dom.acceptBtn.addEventListener('click', acceptIncomingCall);
      dom.declineBtn.addEventListener('click', declineIncomingCall);
      dom.endBtn.addEventListener('click', endCall);
      dom.micBtn.addEventListener('click', toggleMic);
      dom.camBtn.addEventListener('click', toggleCam);
      dom.screenBtn.addEventListener('click', toggleScreenShare);
      dom.soloBtn.addEventListener('click', activateSoloDemoPreview);
    }
    if (socket) {
      bindSocketEvents();
    }
  }

  return {
    init,
    startCall,
    endCall,
  };
})();
