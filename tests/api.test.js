const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DatabaseManager = require('../src/config/DatabaseManager');
const { createApp } = require('../src/app');

let server;
let baseUrl;
let tempDbPath;
let dbInstance;

async function api(route, { method = 'GET', token = null, body = null, formData = null } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !formData) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: formData || (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe('CSE444 Facebook Clone Full-Stack API & SQLite Tests', () => {
  before(async () => {
    // Reset singleton for isolated test DB
    DatabaseManager._instance = null;
    tempDbPath = path.join(os.tmpdir(), `fb-clone-test-${Date.now()}.sqlite`);
    const { httpServer, db } = await createApp({ dbPath: tempDbPath, autoSeed: true });
    server = httpServer;
    dbInstance = db;
    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    dbInstance.close();
    DatabaseManager._instance = null;
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('serves health check and 2 seeded demo profiles with provided photos', async () => {
    const health = await api('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    const demos = await api('/api/auth/demo-accounts');
    assert.equal(demos.status, 200);
    assert.equal(demos.data.accounts.length, 2);
    assert.equal(demos.data.accounts[0].avatar_url, '/uploads/avatars/demo-spriha.jpg');
    assert.equal(demos.data.accounts[1].avatar_url, '/uploads/avatars/demo-puja.jpg');
  });

  it('supports 1-click demo login, multi-session isolation, signup, and password login', async () => {
    const sprihaRes = await api('/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'spriha@facebook.demo' },
    });
    assert.equal(sprihaRes.status, 200);
    assert.ok(sprihaRes.data.token);
    assert.equal(sprihaRes.data.user.full_name, 'Spriha Ghosh');

    const pujaRes = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'puja@facebook.demo', password: 'demo1234' },
    });
    assert.equal(pujaRes.status, 200);
    assert.equal(pujaRes.data.user.full_name, 'Puja Sen');

    // Register a brand new account in SQLite
    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        firstName: 'Arif',
        lastName: 'Islam',
        email: 'arif.test@facebook.demo',
        password: 'password123',
        dob: '2002-05-10',
        gender: 'Male',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.full_name, 'Arif Islam');

    // Logging out Arif does not affect Spriha's session
    await api('/api/auth/logout', { method: 'POST', token: reg.data.token });
    const arifMe = await api('/api/auth/me', { token: reg.data.token });
    assert.equal(arifMe.status, 401);
    const sprihaMe = await api('/api/auth/me', { token: sprihaRes.data.token });
    assert.equal(sprihaMe.status, 200);
  });

  it('creates text, photo, and video posts, reacts, comments, shares, saves, and ranks via Strategy Pattern', async () => {
    const login = await api('/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'spriha@facebook.demo' },
    });
    const token = login.data.token;

    // Upload a real image post using demo JPEG
    const sampleImg = fs.readFileSync(
      path.join(__dirname, '..', 'public', 'uploads', 'avatars', 'demo-spriha.jpg')
    );
    const imgForm = new FormData();
    imgForm.append('content', 'Automated test photo upload 📸 #CSE444');
    imgForm.append('privacy', 'public');
    imgForm.append('media', new Blob([sampleImg], { type: 'image/jpeg' }), 'test-photo.jpg');

    const imgPost = await api('/api/posts', { method: 'POST', token, formData: imgForm });
    assert.equal(imgPost.status, 201);
    assert.equal(imgPost.data.post.media_type, 'image');
    assert.ok(imgPost.data.post.media_url.startsWith('/uploads/posts/'));

    // Upload a video post (.webm)
    const vidForm = new FormData();
    vidForm.append('content', 'Automated test video upload 🎬');
    vidForm.append('privacy', 'public');
    vidForm.append('media', new Blob([Buffer.from('1a45dfa3', 'hex')], { type: 'video/webm' }), 'clip.webm');

    const vidPost = await api('/api/posts', { method: 'POST', token, formData: vidForm });
    assert.equal(vidPost.status, 201);
    assert.equal(vidPost.data.post.media_type, 'video');

    // Verify Watch video filter returns the uploaded video
    const watch = await api('/api/posts?filter=video', { token });
    assert.equal(watch.status, 200);
    assert.ok(watch.data.posts.some((p) => p.id === vidPost.data.post.id));

    // React, Comment, Share, Save
    const pid = imgPost.data.post.id;
    const react = await api(`/api/posts/${pid}/react`, {
      method: 'POST',
      token,
      body: { reactionType: 'love' },
    });
    assert.equal(react.status, 200);
    assert.equal(react.data.reactionType, 'love');

    const comment = await api(`/api/posts/${pid}/comments`, {
      method: 'POST',
      token,
      body: { content: 'Looks awesome! 🔥' },
    });
    assert.equal(comment.status, 201);
    assert.equal(comment.data.comment.content, 'Looks awesome! 🔥');

    const share = await api(`/api/posts/${pid}/share`, {
      method: 'POST',
      token,
      body: { content: 'Sharing this!' },
    });
    assert.equal(share.status, 201);
    assert.equal(share.data.post.shared_post_id, pid);

    const save = await api(`/api/posts/${pid}/save`, { method: 'POST', token });
    assert.equal(save.status, 200);
    assert.equal(save.data.isSaved, true);

    // Strategy pattern sorts
    for (const sort of ['recent', 'top', 'friends']) {
      const feed = await api(`/api/posts?sort=${sort}`, { token });
      assert.equal(feed.status, 200);
      assert.equal(feed.data.sortStrategy, sort);
      assert.ok(feed.data.posts.length >= 4);
    }

    // Cleanup uploaded test files
    for (const url of [imgPost.data.post.media_url, vidPost.data.post.media_url]) {
      const diskPath = path.join(__dirname, '..', 'public', url);
      if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
    }
  });

  it('updates profile info, avatar, cover photo, messages, emoji reactions, and call logs', async () => {
    const spriha = (await api('/api/auth/demo-login', { method: 'POST', body: { email: 'spriha@facebook.demo' } })).data;
    const puja = (await api('/api/auth/demo-login', { method: 'POST', body: { email: 'puja@facebook.demo' } })).data;

    // Profile info update
    const upd = await api('/api/users/profile', {
      method: 'PUT',
      token: spriha.token,
      body: { bio: 'Updated CSE444 Bio ✨', location: 'Ashulia, Dhaka' },
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.user.bio, 'Updated CSE444 Bio ✨');

    // Avatar & Cover uploads
    const sampleImg = fs.readFileSync(
      path.join(__dirname, '..', 'public', 'uploads', 'avatars', 'demo-puja.jpg')
    );
    const avForm = new FormData();
    avForm.append('avatar', new Blob([sampleImg], { type: 'image/jpeg' }), 'new-av.jpg');
    avForm.append('shareToFeed', 'false');
    const avRes = await api('/api/users/avatar', { method: 'POST', token: spriha.token, formData: avForm });
    assert.equal(avRes.status, 200);
    assert.ok(avRes.data.user.avatar_url.startsWith('/uploads/avatars/avatar-'));

    const covForm = new FormData();
    covForm.append('cover', new Blob([sampleImg], { type: 'image/jpeg' }), 'new-cov.jpg');
    covForm.append('shareToFeed', 'false');
    const covRes = await api('/api/users/cover', { method: 'POST', token: spriha.token, formData: covForm });
    assert.equal(covRes.status, 200);
    assert.ok(covRes.data.user.cover_url.startsWith('/uploads/covers/cover-'));

    // Messenger message + emoji reaction + voice/video call log
    const msgForm = new FormData();
    msgForm.append('content', 'Hey Puja! Testing live chat & emojis 🚀❤️');
    const sent = await api(`/api/messages/${puja.user.id}`, {
      method: 'POST',
      token: spriha.token,
      formData: msgForm,
    });
    assert.equal(sent.status, 201);

    const reacted = await api(`/api/messages/${sent.data.message.id}/react`, {
      method: 'POST',
      token: puja.token,
      body: { emoji: '❤️' },
    });
    assert.equal(reacted.status, 200);
    assert.equal(reacted.data.message.reaction, '❤️');

    const callLog = await api('/api/messages/calls/log', {
      method: 'POST',
      token: spriha.token,
      body: { peerId: puja.user.id, callType: 'video', status: 'ended', durationSeconds: 42 },
    });
    assert.equal(callLog.status, 201);
    assert.equal(callLog.data.callLog.duration_seconds, 42);

    // Architecture introspection endpoint
    const arch = await api('/api/system/architecture', { token: spriha.token });
    assert.equal(arch.status, 200);
    assert.equal(arch.data.patterns.length, 8);

    // Bootstrap & distinct demo profile verification
    const sprihaBoot = await api('/api/bootstrap', { token: spriha.token });
    assert.equal(sprihaBoot.status, 200);
    assert.equal(sprihaBoot.data.user.email, 'spriha@facebook.demo');

    const pujaBoot = await api('/api/bootstrap', { token: puja.token });
    assert.equal(pujaBoot.status, 200);
    assert.equal(pujaBoot.data.user.email, 'puja@facebook.demo');

    // Simulate multi-instance serverless: clear sessions table and verify HMAC token still resolves exact user & profile!
    dbInstance.run('DELETE FROM sessions');
    const pujaProfileAfterColdStart = await api(`/api/users/${puja.user.id}`, { token: puja.token });
    assert.equal(pujaProfileAfterColdStart.status, 200);
    assert.equal(pujaProfileAfterColdStart.data.user.email, 'puja@facebook.demo');

    const sprihaProfileAfterColdStart = await api(`/api/users/${spriha.user.id}`, { token: spriha.token });
    assert.equal(sprihaProfileAfterColdStart.status, 200);
    assert.equal(sprihaProfileAfterColdStart.data.user.email, 'spriha@facebook.demo');

    // Cleanup uploaded test files
    for (const url of [avRes.data.user.avatar_url, covRes.data.user.cover_url]) {
      const diskPath = path.join(__dirname, '..', 'public', url);
      if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
    }
  });
});
