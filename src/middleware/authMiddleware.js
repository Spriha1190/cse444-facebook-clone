/**
 * Chain of Responsibility / Middleware Pattern:
 * Extracts and validates session tokens, attaches req.user, and handles errors uniformly.
 */
function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  if (req.headers['x-session-token']) {
    return String(req.headers['x-session-token']).trim();
  }
  return null;
}

function createAuthMiddleware(userRepo) {
  return (req, res, next) => {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please log in.' });
    }
    const user = userRepo.findUserBySessionToken(token);
    if (!user) {
      return res.status(401).json({ error: 'Session expired or invalid. Please log in again.' });
    }
    req.user = user;
    req.sessionToken = token;
    userRepo.touchLastSeen(user.id);
    return next();
  };
}

function errorMiddleware(err, _req, res, _next) {
  const status = err.statusCode || (err.name === 'MulterError' ? 400 : 500);
  let message = err.message || 'Internal server error';
  if (err.code === 'LIMIT_FILE_SIZE') {
    message = 'File is too large. Images up to 12 MB and videos up to 60 MB are allowed.';
  }
  if (status >= 500) {
    console.error('[ServerError]', err);
  }
  res.status(status).json({ error: message });
}

module.exports = {
  extractToken,
  createAuthMiddleware,
  errorMiddleware,
};
