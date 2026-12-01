# CSE444 — Software Architecture & Design Pattern
## Project Report: Social Media Platform (Facebook Clone)

| Field | Details |
|---|---|
| **Course Code & Title** | CSE444 — Software Architecture & Design Pattern |
| **Project Title** | Social Media Platform (Similar to Facebook) |
| **Student Name** | Spriha Ghosh Puja (ID: `0242310005101302`, Section: `64_L`) |
| **GitHub Repository** | https://github.com/Spriha1190/cse444-facebook-clone |
| **Live Application** | https://cse444-facebook-clone.vercel.app/ |
| **Department** | Department of Computer Science & Engineering (CSE) |
| **Institution** | Daffodil International University (DIU) |
| **Technology Stack** | Node.js, Express.js, SQLite (`node:sqlite` + `sql.js`), Socket.IO, WebRTC, Vanilla HTML5/CSS3/ES6 |
| **Storage** | Local Relational SQLite Database (`data/facebook_clone.sqlite`) |

---

## 1. Abstract

This project presents the architectural design and full-stack implementation of a Facebook-inspired Social Media Platform tailored for **CSE444 (Software Architecture & Design Pattern)**. The system focuses on content uploading, sharing, management, real-time delivery, and interactive peer-to-peer communication. Built with a clean **Layered N-Tier + Event-Driven Architecture**, the application demonstrates **8 GoF and Enterprise Design Patterns** directly in production code—Singleton, Adapter, Repository, Factory Method, Observer (Pub/Sub), Strategy, Chain of Responsibility, and Facade—while delivering an authentic Facebook user experience backed by a local SQLite relational database.

---

## 2. Problem Statement & Objectives

### 2.1 Problem Statement
Modern social media applications must coordinate persistent relational data (users, friendships, posts, media assets, reactions, comments, chat threads) alongside low-latency real-time interactions (live messaging, typing indicators, notifications, and peer-to-peer voice/video calling). Without clean architectural separation and design patterns, such codebases quickly degrade into tightly coupled monoliths that are difficult to test, maintain, or extend.

### 2.2 Project Objectives
1. Deliver a functional Facebook-style social media application supporting account creation, 1-click demo login profiles, photo/video posting, profile & cover photo updates, reactions, comments, sharing, stories, friendships, real-time emoji chat, and WebRTC voice & video calling.
2. Persist all user, content, social graph, messaging, and call-log records reliably in a local **SQLite** database.
3. Apply clear **Software Architecture** principles (separation of concerns, layered boundaries, event-driven decoupling) and implement **8 recognizable Design Patterns**.
4. Ensure readiness for GitHub version control and live cloud deployment with automated integration testing and browser verification.

---

## 3. Requirements Analysis

### 3.1 Functional Requirements
- **FR-1 Authentication & Demo Access**: Facebook-style login interface with 2 pre-seeded demo profile cards (using real profile photos), standard email/password authentication, account registration modal, and per-tab session isolation for live 2-user demonstrations.
- **FR-2 Content Publishing & Media Management**: Upload and publish text statuses, colored gradient posts, feelings/activities, photo posts (JPG/PNG/WebP/GIF), and video posts (MP4/WebM/OGV), with edit, delete, privacy (`Public`, `Friends`, `Only me`), share, and save capabilities.
- **FR-3 Social Engagement**: Facebook 7-reaction system (`Like`, `Love`, `Care`, `Haha`, `Wow`, `Sad`, `Angry`), threaded comments with likes, and dynamic feed sorting (`Most Recent`, `Top Posts`, `Friends First`).
- **FR-4 Profile Customization**: Upload and update Profile Picture and Cover Photo with live preview, edit personal Intro/About details, and browse Profile Photos and Videos tabs.
- **FR-5 Stories & Watch**: 24-hour Photo/Video/Text Stories with view counters and quick emoji replies; dedicated Watch video cinema view.
- **FR-6 Real-Time Messenger**: Floating bottom-right chat popups and full 3-pane Messenger supporting live text, categorized Emoji Picker, message reactions, photo/video attachments, voice notes, online presence, typing indicators, and read receipts.
- **FR-7 Voice & Video Calling**: Peer-to-peer WebRTC voice & video calls signaled via Socket.IO with incoming call ringing, accept/decline, mute/camera/screen-share controls, call duration tracking, and SQLite call history pills.

### 3.2 Non-Functional Requirements
- **Security**: Salted `scrypt` password hashing with timing-safe comparison, parameterized SQLite statements preventing SQL injection, MIME/size upload filtering, and XSS-safe rendering using the Sanitizer API (`Element.setHTML`) with strict HTML escaping.
- **Portability**: Dual-adapter SQLite layer supports native Node.js `node:sqlite` (Node 22.5+) with automatic `sql.js` WASM fallback for older runtimes—zero C++ compiler dependencies.
- **Usability & Accessibility**: Responsive desktop/tablet/mobile layout, native `<dialog>` modals with scroll containment, `:user-invalid` form validation feedback, and Light/Dark/System theme switching.

---

## 4. System Architecture

The platform combines **Layered (N-Tier) Architecture** for synchronous REST & media workflows with **Event-Driven Architecture** for real-time messaging, notifications, and WebRTC signaling.

```mermaid
flowchart TB
    subgraph Client["Presentation Layer (Browser SPA)"]
        UI["Facebook UI Views\n(Login, Feed, Profile, Friends, Watch, Messenger)"]
        APIFacade["ApiClient (Facade)\nREST + FormData + Tab Auth"]
        RTCFacade["WebRTCFacade (Facade)\nRTCPeerConnection + Canvas Fallback"]
        SockClient["Socket.IO Client"]
    end

    subgraph Server["Application Server (Node.js + Express)"]
        MW["Middleware Pipeline\n(Chain of Responsibility: Helmet, Auth, Multer Factory, Error)"]
        Ctrl["API Controllers\n(src/controllers/apiRouter.js)"]
        Svc["Service Layer\n(AuthService, SocialService + FeedRankingStrategy)"]
        Bus["DomainEventBus\n(Observer / Pub-Sub)"]
        SockSrv["SocketServer Observer\n(Presence, Live Chat, WebRTC Signaling)"]
    end

    subgraph Data["Data Access & Storage Layer"]
        Repos["7 Repositories\n(User, Post, Friendship, Message, Story, Notification, CallLog)"]
        DBMgr["DatabaseManager (Singleton)\n+ SqliteAdapter (node:sqlite / sql.js)"]
        SQLite[("SQLite Local Store\ndata/facebook_clone.sqlite")]
        Files[("Local Media Store\npublic/uploads/")]
    end

    UI --> APIFacade
    UI --> RTCFacade
    APIFacade -->|HTTP REST / Multipart| MW
    RTCFacade <-->|SDP / ICE Signaling| SockClient
    SockClient <-->|WebSocket| SockSrv

    MW --> Ctrl --> Svc
    Svc --> Repos --> DBMgr --> SQLite
    MW --> Files
    Svc -->|publish events| Bus
    Bus -->|notify observers| SockSrv
    SockSrv --> Repos
```

### 4.1 WebRTC Voice & Video Call Signaling Sequence

```mermaid
sequenceDiagram
    participant Caller as Caller (Tab 1: Spriha)
    participant Server as Socket.IO Signaling Server
    participant DB as SQLite (call_logs & messages)
    participant Callee as Callee (Tab 2: Puja)

    Caller->>Server: call:initiate {toUserId, callType}
    Server->>DB: INSERT call_logs (status='ringing')
    Server-->>Caller: call:created {callId, peerOnline}
    Server-->>Callee: call:incoming {callId, callType, caller}
    Callee->>Server: call:accept {toUserId, callId}
    Server-->>Caller: call:accepted
    Caller->>Server: call:offer {SDP Offer}
    Server-->>Callee: call:offer {SDP Offer}
    Callee->>Server: call:answer {SDP Answer}
    Server-->>Caller: call:answer {SDP Answer}
    Caller<<->>Callee: Bidirectional ICE Candidates & Direct P2P Audio/Video Stream
    Caller->>Server: call:end {callId, durationSeconds}
    Server->>DB: UPDATE call_logs & INSERT call_log chat pill
    Server-->>Callee: call:ended
```

---

## 5. Database Design (SQLite Local Store)

The local SQLite database (`data/facebook_clone.sqlite`) enables `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL` across **13 normalized tables** with targeted composite indexes.

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : owns
    USERS ||--o{ POSTS : authors
    USERS ||--o{ POST_REACTIONS : gives
    POSTS ||--o{ POST_REACTIONS : receives
    POSTS ||--o{ COMMENTS : has
    USERS ||--o{ COMMENTS : writes
    COMMENTS ||--o{ COMMENT_LIKES : receives
    USERS ||--o{ SAVED_POSTS : bookmarks
    POSTS ||--o{ SAVED_POSTS : saved_in
    USERS ||--o{ STORIES : publishes
    STORIES ||--o{ STORY_VIEWS : tracked_by
    USERS ||--o{ FRIENDSHIPS : requests_or_accepts
    USERS ||--o{ MESSAGES : sends_or_receives
    USERS ||--o{ CALL_LOGS : initiates_or_receives
    USERS ||--o{ NOTIFICATIONS : receives
```

| Table | Key Columns & Constraints | Responsibility |
|---|---|---|
| `users` | `id`, `full_name`, `email (UNIQUE)`, `password_hash`, `avatar_url`, `cover_url`, `bio`, `is_demo` | User accounts, profile metadata, demo flag |
| `sessions` | `token (PK)`, `user_id (FK)`, `expires_at` | Multi-session token store enabling concurrent demo tabs |
| `posts` | `id`, `user_id`, `content`, `media_url`, `media_type`, `privacy`, `shared_post_id` | News feed posts, photos, videos, shared posts |
| `post_reactions` | `post_id`, `user_id`, `reaction_type`, `UNIQUE(post_id, user_id)` | Facebook 7-reaction tracking |
| `comments` / `comment_likes` | `post_id`, `user_id`, `parent_comment_id`, `content` | Comments, replies, comment likes |
| `saved_posts` | `PRIMARY KEY(user_id, post_id)` | User bookmarks |
| `stories` / `story_views` | `user_id`, `caption`, `media_url`, `expires_at` | 24-hour ephemeral stories & view analytics |
| `friendships` | `requester_id`, `addressee_id`, `status ('pending'|'accepted')` | Bidirectional social graph |
| `messages` | `sender_id`, `receiver_id`, `content`, `msg_type`, `media_url`, `reaction`, `is_read` | Persistent Messenger history & call summary pills |
| `call_logs` | `caller_id`, `callee_id`, `call_type`, `status`, `duration_seconds` | Voice & video call audit trail |
| `notifications` | `user_id`, `actor_id`, `type`, `entity_id`, `text`, `is_read` | Real-time activity feed notifications |

---

## 6. Software Design Patterns Implemented

This project implements **8 concrete design patterns** verifiable both in source code and live at runtime via **Account Menu → CSE444 Architecture**:

1. **Singleton Pattern** (`src/config/DatabaseManager.js`)
   - *Category*: Creational.
   - *Implementation*: `DatabaseManager.getInstance()` ensures only one SQLite database handle and schema bootstrap exist across the entire Node.js process, avoiding lock contention and duplicate connections.
2. **Adapter Pattern** (`src/config/DatabaseManager.js` — `NodeSqliteAdapter` & `SqlJsAdapter`)
   - *Category*: Structural.
   - *Implementation*: Wraps Node.js's built-in `node:sqlite` (`DatabaseSync`) and `sql.js` (WASM SQLite) behind an identical `{ exec, run, get, all, close }` interface so repositories work identically across Node 20–26 and cloud environments without C++ native build failures.
3. **Repository Pattern** (`src/repositories/*.js`)
   - *Category*: Enterprise / Architectural.
   - *Implementation*: 7 dedicated repositories (`UserRepository`, `PostRepository`, `FriendshipRepository`, `MessageRepository`, `StoryRepository`, `NotificationRepository`, `CallLogRepository`) isolate all parameterized SQLite queries and relational hydration from HTTP controllers and services.
4. **Factory Method Pattern** (`src/patterns/MediaUploadFactory.js`, `src/patterns/NotificationFactory.js`)
   - *Category*: Creational.
   - *Implementation*: `MediaUploadFactory.createUploader(kind)` encapsulates MIME allowlists, byte limits (12 MB images / 60 MB videos), upload subdirectories, and UUID filenames for `'avatar'`, `'cover'`, `'post'`, `'story'`, and `'chat'`. `NotificationFactory.create(type, ctx)` standardizes domain notification copy across reactions, comments, shares, friend requests, and missed calls.
5. **Observer / Publish-Subscribe Pattern** (`src/patterns/EventBus.js`, `src/realtime/SocketServer.js`)
   - *Category*: Behavioral.
   - *Implementation*: `SocialService` publishes domain events (`post:created`, `post:reacted`, `comment:added`, `message:sent`, `friend:requested`, `notification:created`) to `DomainEventBus` without knowing anything about Socket.IO. `SocketServer` subscribes as an observer and fans out live events to connected sockets.
6. **Strategy Pattern** (`src/patterns/FeedRankingStrategy.js`)
   - *Category*: Behavioral.
   - *Implementation*: `FeedRankingContext` delegates post ordering to interchangeable strategies (`ChronologicalFeedStrategy`, `EngagementFeedStrategy`, `FriendsFirstFeedStrategy`), selectable live in the News Feed UI (`Most Recent` / `Top Posts` / `Friends First`).
7. **Chain of Responsibility Pattern** (`src/middleware/authMiddleware.js`, `src/app.js`)
   - *Category*: Behavioral.
   - *Implementation*: Express middleware pipelines sequentially apply security headers (`helmet`), CORS, compression, JSON parsing, Bearer token validation (`createAuthMiddleware`), multipart file processing, route handling, and centralized error formatting (`errorMiddleware`).
8. **Facade Pattern** (`public/js/api.js` & `public/js/rtc.js`)
   - *Category*: Structural.
   - *Implementation*: `ApiClient` hides token management, headers, JSON parsing, and `FormData` uploads behind clean method calls. `WebRTCFacade` hides `RTCPeerConnection`, STUN configuration, ICE candidate queuing, synthetic canvas fallback, and Socket.IO signaling behind `startCall()`, `acceptIncomingCall()`, and `endCall()`.

---

## 7. Verification & Testing Summary

### 7.1 Automated Integration Test Suite (`npm test`)
Executed via Node.js built-in test runner (`node --test tests/api.test.js`) against an isolated SQLite database:
- **Test 1 (PASS)**: Health endpoint + 2 seeded demo profiles serving both provided demo profile images.
- **Test 2 (PASS)**: 1-click demo login, password login, new account registration, and multi-session logout isolation.
- **Test 3 (PASS)**: Photo upload, video upload (`.webm`), Watch video filter, 7-reaction toggle, commenting, post sharing, post saving, and all 3 Strategy Pattern feed rankings (`recent`, `top`, `friends`).
- **Test 4 (PASS)**: Profile editing, Avatar upload, Cover Photo upload, Messenger messaging, emoji message reactions, call logging, and Architecture introspection endpoint.

### 7.2 Live End-to-End Browser Verification
Verified on `http://localhost:3000` across all 10 user journeys with **0 console errors**, **0 broken images**, and visual checks in both Light and Dark modes:
1. Facebook-style Login page with both demo profile photos & Sign Up modal.
2. 1-click Demo Login into full News Feed, Stories, and Contacts.
3. Live Strategy Pattern switching (`Most Recent` ↔ `Top Posts` ↔ `Friends First`).
4. Real image file upload post & instant feed rendering.
5. Real-time commenting & reactions.
6. Profile page with Cover Photo & Profile Picture update modals.
7. Watch tab live WebM video upload & HTML5 video player playback.
8. Floating Messenger chat popup with Emoji Picker & live message thread.
9. Video Call modal with live synthetic camera stream, timer, and chat call-log pill.
10. Dark/Light theme toggle & CSE444 Architecture Inspector displaying all 8 patterns and live SQLite row counts.

---

## 8. Presentation Q&A Preparation Guide (For Instructor's 2 Questions)

Below are high-probability CSE444 instructor questions and concise, confident answers:

1. **Q: What architectural style does your social media platform follow, and why?**  
   **A:** It combines a **Layered N-Tier Architecture** (Presentation → Controller → Service → Repository → SQLite) for maintainable REST/media workflows with an **Event-Driven Architecture** (`DomainEventBus` + Socket.IO) for low-latency real-time chat, presence, notifications, and WebRTC signaling.

2. **Q: How did you apply the Observer pattern without coupling your business services to Socket.IO?**  
   **A:** `SocialService` publishes typed domain events to `DomainEventBus` (`src/patterns/EventBus.js`). `SocketServer` (`src/realtime/SocketServer.js`) subscribes to those events independently. This makes services unit-testable without sockets and lets us add new observers (e.g., email alerts or analytics) with zero changes to `SocialService`.

3. **Q: Where is the Strategy pattern used, and what problem does it solve?**  
   **A:** In `src/patterns/FeedRankingStrategy.js`, three interchangeable classes (`ChronologicalFeedStrategy`, `EngagementFeedStrategy`, `FriendsFirstFeedStrategy`) implement `rank(posts, context)`. Users can toggle between *Most Recent*, *Top Posts*, and *Friends First* at runtime without `if/else` spaghetti inside `SocialService`.

4. **Q: Why did you combine Singleton and Adapter for SQLite?**  
   **A:** **Singleton** (`DatabaseManager`) ensures a single shared SQLite connection with WAL mode and foreign keys enabled. **Adapter** (`NodeSqliteAdapter` vs `SqlJsAdapter`) abstracts Node 22+'s built-in `node:sqlite` and pure-JS `sql.js` behind one interface so the app runs anywhere without native C++ build errors.

5. **Q: Explain your use of the Factory Method pattern.**  
   **A:** `MediaUploadFactory.createUploader(kind)` encapsulates per-domain storage paths, MIME allowlists, and file-size limits for avatars, covers, post photos/videos, stories, and chat media. `NotificationFactory.create(type, ctx)` creates uniform notification records for reactions, comments, shares, friend requests, and calls.

6. **Q: How does your Repository pattern improve maintainability?**  
   **A:** All SQLite queries live strictly inside `src/repositories/*.js` (7 repositories). Controllers and services never write raw SQL, making it straightforward to optimize queries, swap SQLite for PostgreSQL later, or test layers independently.

7. **Q: How do voice and video calls work architecturally?**  
   **A:** Calling uses **WebRTC** for direct peer-to-peer media streaming, with **Socket.IO** acting as the signaling broker for `call:initiate`, `call:accept`, SDP `offer`/`answer`, and ICE candidates. On the frontend, `WebRTCFacade` (`public/js/rtc.js`) simplifies peer setup and provides a synthetic Canvas+Audio stream fallback when no webcam/mic hardware is present.

8. **Q: How do you secure user passwords and prevent SQL Injection / XSS?**  
   **A:** Passwords use salted `crypto.scryptSync` with `crypto.timingSafeEqual`. Every SQLite query uses parameterized `?` placeholders (no string interpolation). User-generated text is sanitized via the native Sanitizer API (`Element.setHTML`) with strict HTML escaping, and uploads enforce strict MIME/size checks.

9. **Q: How does your app allow demonstrating two users chatting/calling on a single laptop?**  
   **A:** Authentication tokens are stored per-tab in `sessionStorage` and mapped to individual rows in the SQLite `sessions` table. Opening the **2nd Demo Window** signs into the second demo profile without overwriting the first tab's session.

10. **Q: How would you scale this architecture for millions of users?**  
    **A:** Because of our Repository and Observer boundaries, we could swap the SQLite adapter for PostgreSQL + read replicas, move uploaded files to S3/CDN behind `MediaUploadFactory`, replace the in-memory `EventBus` with Redis Pub/Sub + Socket.IO Redis Adapter for horizontal scaling across multiple Node servers, and add TURN servers for WebRTC behind strict corporate NATs.
