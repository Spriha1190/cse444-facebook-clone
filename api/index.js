const { createApp } = require('../src/app');

let appPromise = null;

module.exports = async (req, res) => {
  if (!appPromise) {
    appPromise = createApp({ autoSeed: true }).then(({ app }) => app);
  }
  const app = await appPromise;
  return app(req, res);
};
