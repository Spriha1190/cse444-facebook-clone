const { PORT } = require('./config/env');
const { createApp } = require('./app');

async function start() {
  const { httpServer, db } = await createApp();

  httpServer.listen(PORT, () => {
    console.log('');
    console.log('==============================================================');
    console.log('  CSE444 Social Media Platform (Facebook Clone)');
    console.log(`  Server running at: http://localhost:${PORT}`);
    console.log(`  SQLite Engine:     ${db.getEngineName()}`);
    console.log('  Demo Logins:       spriha@facebook.demo / demo1234');
    console.log('                     puja@facebook.demo   / demo1234');
    console.log('==============================================================');
    console.log('');
  });

  const shutdown = () => {
    httpServer.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
