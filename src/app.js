const http = require('http');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');

const { PUBLIC_DIR, UPLOAD_DIR, DB_PATH, IS_VERCEL } = require('./config/env');
const DatabaseManager = require('./config/DatabaseManager');
const UserRepository = require('./repositories/UserRepository');
const PostRepository = require('./repositories/PostRepository');
const FriendshipRepository = require('./repositories/FriendshipRepository');
const MessageRepository = require('./repositories/MessageRepository');
const StoryRepository = require('./repositories/StoryRepository');
const NotificationRepository = require('./repositories/NotificationRepository');
const CallLogRepository = require('./repositories/CallLogRepository');
const AuthService = require('./services/AuthService');
const SocialService = require('./services/SocialService');
const { createAuthMiddleware, errorMiddleware } = require('./middleware/authMiddleware');
const createApiRouter = require('./controllers/apiRouter');
const SocketServer = require('./realtime/SocketServer');
const { seedDatabase } = require('./scripts/seed');

async function createApp({ dbPath = DB_PATH, autoSeed = true } = {}) {
  const db = await DatabaseManager.getInstance().init(dbPath);
  if (autoSeed) {
    await seedDatabase(db);
  }

  const userRepo = new UserRepository(db);
  const postRepo = new PostRepository(db);
  const friendRepo = new FriendshipRepository(db);
  const messageRepo = new MessageRepository(db);
  const storyRepo = new StoryRepository(db);
  const notificationRepo = new NotificationRepository(db);
  const callLogRepo = new CallLogRepository(db);

  const authService = new AuthService(userRepo, notificationRepo);
  const socialService = new SocialService({
    postRepo,
    userRepo,
    friendRepo,
    storyRepo,
    messageRepo,
    notificationRepo,
    callLogRepo,
  });

  const requireAuth = createAuthMiddleware(userRepo);

  const app = express();
  const httpServer = http.createServer(app);
  let socketServer = null;

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
    })
  );
  app.use(cors({ origin: true, credentials: true }));
  app.use(compression());
  app.use(express.json({ limit: '4mb' }));
  app.use(express.urlencoded({ extended: true, limit: '4mb' }));

  // Serve runtime uploads (supports /tmp/fb-uploads on Vercel serverless as well as local public/uploads)
  app.use(
    '/uploads',
    express.static(UPLOAD_DIR, {
      etag: true,
      maxAge: 0,
      setHeaders: (res, filePath) => {
        if (/\.(mp4|webm|ogv|mov)$/i.test(filePath)) {
          res.setHeader('Accept-Ranges', 'bytes');
        }
      },
    })
  );

  // Serve static files & bundled demo uploads with Range support for HTML5 video streaming
  app.use(
    express.static(PUBLIC_DIR, {
      etag: true,
      maxAge: 0,
      setHeaders: (res, filePath) => {
        if (/\.(mp4|webm|ogv|mov)$/i.test(filePath)) {
          res.setHeader('Accept-Ranges', 'bytes');
        }
      },
    })
  );

  // Mount REST API
  const apiRouter = createApiRouter({
    db,
    userRepo,
    postRepo,
    friendRepo,
    storyRepo,
    messageRepo,
    notificationRepo,
    callLogRepo,
    authService,
    socialService,
    requireAuth,
    getSocketServer: () => socketServer,
  });
  app.use('/api', apiRouter);

  // SPA fallback for client routes
  app.get(/^\/(?!api\/|uploads\/|socket\.io\/).*/, (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  // Centralized error handling middleware
  app.use(errorMiddleware);

  // Attach Socket.IO + WebRTC signaling server on persistent Node runtimes (skip on Vercel serverless)
  if (!IS_VERCEL) {
    socketServer = new SocketServer(httpServer, {
      userRepo,
      messageRepo,
      callLogRepo,
      socialService,
    });
  }

  return { app, httpServer, socketServer, db };
}

module.exports = { createApp };
