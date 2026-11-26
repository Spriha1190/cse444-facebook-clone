const UserRepository = require('../repositories/UserRepository');

class AuthService {
  constructor(userRepo, notificationRepo) {
    this.userRepo = userRepo;
    this.notificationRepo = notificationRepo;
  }

  getDemoAccounts() {
    return this.userRepo.findDemoAccounts();
  }

  register({ firstName, lastName, email, password, dob = '', gender = '' }) {
    const fn = String(firstName || '').trim();
    const ln = String(lastName || '').trim();
    const em = String(email || '').trim().toLowerCase();
    const pw = String(password || '');

    if (!fn || !ln) {
      const e = new Error('First name and surname are required.');
      e.statusCode = 400;
      throw e;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
      const e = new Error('Please enter a valid email address.');
      e.statusCode = 400;
      throw e;
    }
    if (pw.length < 6) {
      const e = new Error('Password must be at least 6 characters long.');
      e.statusCode = 400;
      throw e;
    }
    if (this.userRepo.findByEmailWithHash(em)) {
      const e = new Error('An account with this email already exists. Try logging in instead.');
      e.statusCode = 409;
      throw e;
    }

    const user = this.userRepo.create({
      firstName: fn,
      lastName: ln,
      email: em,
      password: pw,
      dob,
      gender,
      bio: 'New to FaceConnect!',
      avatarUrl: '/assets/avatar-default.svg',
      coverUrl: '/assets/cover-tech.svg',
    });

    // Welcome notification from first demo user if present
    const demos = this.userRepo.findDemoAccounts();
    if (demos[0]) {
      this.notificationRepo.create({
        user_id: user.id,
        actor_id: demos[0].id,
        type: 'system',
        entity_id: null,
        text: `Welcome to Facebook Clone, ${user.first_name}! Try updating your profile picture or creating a post.`,
      });
    }

    const session = this.userRepo.createSession(user.id);
    return { token: session.token, user };
  }

  login({ email, password }) {
    const em = String(email || '').trim().toLowerCase();
    const pw = String(password || '');
    if (!em || !pw) {
      const e = new Error('Email and password are required.');
      e.statusCode = 400;
      throw e;
    }

    const row = this.userRepo.findByEmailWithHash(em);
    if (!row || !UserRepository.verifyPassword(pw, row.password_hash)) {
      const e = new Error('Invalid email or password. Check your credentials and try again.');
      e.statusCode = 401;
      throw e;
    }

    const user = this.userRepo.toPublicUser(row);
    this.userRepo.touchLastSeen(user.id);
    const session = this.userRepo.createSession(user.id);
    return { token: session.token, user };
  }

  demoLogin({ userId, email }) {
    let user = null;
    if (email) {
      const row = this.userRepo.findByEmailWithHash(email);
      user = this.userRepo.toPublicUser(row);
    }
    if (!user && userId) {
      user = this.userRepo.findById(userId);
    }
    if (!user || !user.is_demo) {
      const e = new Error('Selected demo account was not found.');
      e.statusCode = 404;
      throw e;
    }
    this.userRepo.touchLastSeen(user.id);
    const session = this.userRepo.createSession(user.id);
    return { token: session.token, user };
  }

  logout(token) {
    this.userRepo.deleteSession(token);
  }
}

module.exports = AuthService;
