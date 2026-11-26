const DatabaseManager = require('../config/DatabaseManager');
const UserRepository = require('../repositories/UserRepository');
const PostRepository = require('../repositories/PostRepository');
const FriendshipRepository = require('../repositories/FriendshipRepository');
const MessageRepository = require('../repositories/MessageRepository');
const StoryRepository = require('../repositories/StoryRepository');
const NotificationRepository = require('../repositories/NotificationRepository');

// Precomputed scrypt hash for 'demo1234' so serverless cold-start seeding takes ~2ms instead of ~650ms
const DEMO_PW_HASH =
  '582d45547274238cdeacacd516d5571b:5a3ccb13b0de23c3bcdfa4b2bc3ce55f62364572d4fba8e04fa4130999b8328b5b5a88f97623d70bde3a74ea05e87a09d01814501c12f2131d4b92281a98d5c2';

async function seedDatabase(db) {
  const userRepo = new UserRepository(db);
  if (userRepo.countAll() > 0) {
    return { seeded: false, reason: 'Database already populated' };
  }

  const postRepo = new PostRepository(db);
  const friendRepo = new FriendshipRepository(db);
  const messageRepo = new MessageRepository(db);
  const storyRepo = new StoryRepository(db);
  const notifRepo = new NotificationRepository(db);

  // 1. Two Primary Demo Login Profiles (using the 2 provided photos!)
  const spriha = userRepo.create({
    firstName: 'Spriha',
    lastName: 'Ghosh',
    email: 'spriha@facebook.demo',
    passwordHashOverride: DEMO_PW_HASH,
    bio: 'CSE Student at Daffodil International University | Software Architecture & Design Patterns (CSE444)',
    work: 'Software Architecture Student · CSE444',
    education: 'B.Sc. in Computer Science & Engineering, DIU',
    location: 'Dhaka, Bangladesh',
    relationshipStatus: 'Single',
    dob: '2003-04-15',
    gender: 'Female',
    avatarUrl: '/uploads/avatars/demo-spriha.jpg',
    coverUrl: '/assets/cover-campus.svg',
    isDemo: 1,
    isVerified: 1,
  });

  const puja = userRepo.create({
    firstName: 'Puja',
    lastName: 'Sen',
    email: 'puja@facebook.demo',
    passwordHashOverride: DEMO_PW_HASH,
    bio: 'Full-Stack Developer & Creative Designer | Loves photography, real-time apps, and coffee ☕',
    work: 'UI/UX & Frontend Developer',
    education: 'Computer Science & Engineering, DIU',
    location: 'Dhaka, Bangladesh',
    relationshipStatus: 'Single',
    dob: '2003-08-22',
    gender: 'Female',
    avatarUrl: '/uploads/avatars/demo-puja.jpg',
    coverUrl: '/assets/cover-sunset.svg',
    isDemo: 1,
    isVerified: 1,
  });

  // 2. Community Demo Friends
  const rafiq = userRepo.create({
    firstName: 'Rafiq',
    lastName: 'Hasan',
    email: 'rafiq@facebook.demo',
    passwordHashOverride: DEMO_PW_HASH,
    bio: 'Backend & Distributed Systems Engineer | Node.js & SQLite fan',
    work: 'Teaching Assistant · CSE Department',
    education: 'Daffodil International University',
    location: 'Dhanmondi, Dhaka',
    relationshipStatus: 'Single',
    dob: '2002-01-12',
    gender: 'Male',
    avatarUrl: '/assets/avatar-rafiq.svg',
    coverUrl: '/assets/cover-tech.svg',
    isDemo: 0,
    isVerified: 0,
  });

  const nusrat = userRepo.create({
    firstName: 'Nusrat',
    lastName: 'Jahan',
    email: 'nusrat@facebook.demo',
    passwordHashOverride: DEMO_PW_HASH,
    bio: 'AI & Data Science enthusiast | Campus photography club 📸',
    work: 'Research Intern · AI Lab',
    education: 'Daffodil International University',
    location: 'Uttara, Dhaka',
    relationshipStatus: 'Single',
    dob: '2003-11-03',
    gender: 'Female',
    avatarUrl: '/assets/avatar-nusrat.svg',
    coverUrl: '/assets/cover-sunset.svg',
    isDemo: 0,
    isVerified: 0,
  });

  const tanvir = userRepo.create({
    firstName: 'Tanvir',
    lastName: 'Ahmed',
    email: 'tanvir@facebook.demo',
    passwordHashOverride: DEMO_PW_HASH,
    bio: 'Cloud & DevOps Explorer | Open source contributor',
    work: 'Junior Cloud Engineer',
    education: 'Daffodil International University',
    location: 'Mirpur, Dhaka',
    relationshipStatus: 'Single',
    dob: '2002-06-18',
    gender: 'Male',
    avatarUrl: '/assets/avatar-tanvir.svg',
    coverUrl: '/assets/cover-tech.svg',
    isDemo: 0,
    isVerified: 0,
  });

  // 3. Friendships
  friendRepo.sendRequest(spriha.id, puja.id);
  friendRepo.acceptRequest(puja.id, spriha.id);

  friendRepo.sendRequest(spriha.id, rafiq.id);
  friendRepo.acceptRequest(rafiq.id, spriha.id);

  friendRepo.sendRequest(puja.id, nusrat.id);
  friendRepo.acceptRequest(nusrat.id, puja.id);

  // Incoming pending request for Spriha (so Friend Requests UI is active!)
  friendRepo.sendRequest(nusrat.id, spriha.id);
  // Incoming pending request for Puja
  friendRepo.sendRequest(tanvir.id, puja.id);

  // 4. Seed Posts
  const post1 = postRepo.create({
    userId: spriha.id,
    content:
      'Sunny afternoon on campus! Excited to present our CSE444 Software Architecture & Design Pattern social media platform — complete with SQLite local storage, real-time Messenger, emoji reactions, media uploads, and WebRTC voice & video calling! 🚀💙 #CSE444 #SoftwareArchitecture #DIU',
    feeling: 'feeling excited 🎉',
    privacy: 'public',
    mediaUrl: '/uploads/avatars/demo-spriha.jpg',
    mediaType: 'image',
    mediaMime: 'image/jpeg',
  });

  const post2 = postRepo.create({
    userId: puja.id,
    content:
      'Evening portraits and peaceful vibes ✨ Try clicking the Messenger icon or my name on the Contacts sidebar to test real-time chat, emoji reactions, voice call, and video call! 📸🖤 #Photography #DesignPatterns',
    feeling: 'feeling happy 😊',
    privacy: 'public',
    mediaUrl: '/uploads/avatars/demo-puja.jpg',
    mediaType: 'image',
    mediaMime: 'image/jpeg',
  });

  const post3 = postRepo.create({
    userId: rafiq.id,
    content:
      'Which design pattern is your favorite in CSE444? Ours uses Singleton, Adapter, Repository, Factory Method, Observer (Pub/Sub), Strategy, and Facade — all working together in production code! 💻✨',
    backgroundStyle: 'linear-gradient(135deg, #1877f2 0%, #7b2ff7 100%)',
    privacy: 'public',
  });

  const post4 = postRepo.create({
    userId: nusrat.id,
    content:
      'Just uploaded our new campus study group guidelines. Remember you can post both Photos AND Videos (MP4/WebM) directly from the "What\'s on your mind?" box, and browse all videos inside the Watch tab! 🎬📚',
    feeling: 'studying 📚',
    privacy: 'public',
  });

  // 5. Reactions & Comments
  postRepo.toggleReaction(post1.id, puja.id, 'love');
  postRepo.toggleReaction(post1.id, rafiq.id, 'wow');
  postRepo.toggleReaction(post1.id, nusrat.id, 'care');

  postRepo.toggleReaction(post2.id, spriha.id, 'love');
  postRepo.toggleReaction(post2.id, rafiq.id, 'like');
  postRepo.toggleReaction(post2.id, tanvir.id, 'love');

  postRepo.toggleReaction(post3.id, spriha.id, 'like');
  postRepo.toggleReaction(post3.id, puja.id, 'haha');

  postRepo.addComment({
    postId: post1.id,
    userId: puja.id,
    content: 'Love the campus photo! The architecture patterns came out super clean 😍👏',
  });
  postRepo.addComment({
    postId: post1.id,
    userId: rafiq.id,
    content: 'Strategy pattern for switching feed ranking is a great touch for CSE444!',
  });
  postRepo.addComment({
    postId: post2.id,
    userId: spriha.id,
    content: 'Gorgeous shot! Let\'s test a live video call in Messenger soon 📹💙',
  });

  // 6. Stories
  storyRepo.create({
    userId: spriha.id,
    caption: 'Campus vibes & CSE444 Demo Ready! 💙🎓',
    mediaUrl: '/uploads/avatars/demo-spriha.jpg',
    mediaType: 'image',
  });
  storyRepo.create({
    userId: puja.id,
    caption: 'Black saree evening ✨🖤',
    mediaUrl: '/uploads/avatars/demo-puja.jpg',
    mediaType: 'image',
  });
  storyRepo.create({
    userId: rafiq.id,
    caption: 'Singleton + Observer + Strategy + Factory = Clean Architecture ⚡',
    bgColor: 'linear-gradient(135deg, #0f172a, #1877f2)',
    mediaType: 'text',
  });

  // 7. Initial Messenger conversation between Spriha & Puja
  messageRepo.send({
    senderId: puja.id,
    receiverId: spriha.id,
    content: 'Hey Spriha! 👋 Ready for the CSE444 Software Architecture presentation?',
    msgType: 'text',
  });
  messageRepo.send({
    senderId: spriha.id,
    receiverId: puja.id,
    content: 'Yes!! Everything is saved in SQLite and live chat + voice/video calls are working 🚀💙',
    msgType: 'text',
  });
  messageRepo.send({
    senderId: puja.id,
    receiverId: spriha.id,
    content: 'Awesome! Click the 📞 or 📹 buttons above to test voice or video calling anytime! 🎉',
    msgType: 'text',
  });

  // 8. Seed notifications
  notifRepo.create({
    user_id: spriha.id,
    actor_id: puja.id,
    type: 'reaction',
    entity_id: post1.id,
    text: 'Puja Sen reacted ❤️ to your post.',
  });
  notifRepo.create({
    user_id: spriha.id,
    actor_id: nusrat.id,
    type: 'friend_request',
    entity_id: nusrat.id,
    text: 'Nusrat Jahan sent you a friend request.',
  });
  notifRepo.create({
    user_id: puja.id,
    actor_id: spriha.id,
    type: 'comment',
    entity_id: post2.id,
    text: 'Spriha Ghosh commented on your post: "Gorgeous shot! Let\'s test a live video call..."',
  });

  return { seeded: true, users: 5, posts: 4 };
}

if (require.main === module) {
  (async () => {
    const db = await DatabaseManager.getInstance().init();
    const result = await seedDatabase(db);
    console.log('Seed result:', result, 'Engine:', db.getEngineName());
    db.close();
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { seedDatabase };
