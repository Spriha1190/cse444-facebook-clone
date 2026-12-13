# Facebook Clone — Social Media Platform (CSE444)

> **Course:** CSE444 — Software Architecture & Design Pattern  
> **Project Option:** Social Media Platform (Similar to Facebook) focusing on content uploading, sharing, management, real-time delivery, and communication.

A full-stack, real-time Facebook-inspired social media platform powered by **Node.js**, **Express**, **SQLite local storage**, **Socket.IO**, and **WebRTC**, engineered around **8 textbook Software Design Patterns**.

---

## Demo Login Accounts (Pre-Seeded in SQLite)

The login screen features Facebook's iconic **Recent Logins** cards with both demo profile photos for **1-click instant sign-in**, or you can sign in manually or click **Create new account**:

| Demo Profile | Email | Password | Profile Photo |
|---|---|---|---|
| **Spriha Ghosh** | `spriha@facebook.demo` | `demo1234` | `public/uploads/avatars/demo-spriha.jpg` |
| **Puja Sen** | `puja@facebook.demo` | `demo1234` | `public/uploads/avatars/demo-puja.jpg` |

> **Live 2-User Demo Tip:** While signed in, open the top-right **Account Menu → Open 2nd Demo Window** to launch the other demo profile in a second tab (isolated per tab via `sessionStorage`) and demonstrate real-time messaging, emoji reactions, typing indicators, voice calls, and video calls side-by-side!

---

## Key Features

- **Facebook-Style Authentication & Account Creation**: Iconic 2-column login screen, 2 clickable Demo Profile cards with photos, email/password login with `crypto.scryptSync` salted hashing, and a Facebook Sign Up modal persisting directly to local SQLite.
- **Content Uploading & Management**:
  - Publish text posts, colored gradient status posts, feelings/activities, **Photo posts** (JPG/PNG/WebP/GIF), and **Video posts** (MP4/WebM/OGV up to 60 MB).
  - Dedicated **Watch (Video)** tab with full HTML5 video players and a 1-click **Quick Demo Clip** recorder.
  - Edit/delete own posts, privacy controls (`Public`, `Friends`, `Only me`), **Share** posts with quoted previews, and **Save** bookmarks.
  - Interactive **7-Reaction Tray** (`👍 Like`, `❤️ Love`, `🤗 Care`, `😆 Haha`, `😮 Wow`, `😢 Sad`, `😠 Angry`) and real-time comments with likes.
- **Full Profile & Cover Customization**:
  - Upload & preview new **Profile Picture** and **Cover Photo** (optionally shared to News Feed).
  - Edit Bio, Work, Education, Location, Relationship Status, and browse Profile tabs (`Posts`, `About`, `Friends`, `Photos`, `Videos`).
- **Stories**: 24-hour Photo, Video, and Gradient Text Stories with viewer modal, view count tracking, and instant emoji replies to Messenger.
- **Real-Time Messenger (Floating Popups + Full Inbox)**:
  - Docked bottom-right Facebook chat windows + full 3-column Messenger view.
  - Categorized **Emoji Picker**, big emoji bubbles, quick `👍` button, message emoji reactions, photo/video attachments, **Voice Note recording**, live online presence dots, typing indicators, and read receipts.
- **WebRTC Voice & Video Calling**:
  - Live peer-to-peer WebRTC voice & video calling with Socket.IO signaling, incoming call ringing modal (Accept / Decline), synthesized ringtone, mute mic, toggle camera, screen sharing, call timer, and SQLite call history pills in chat.
  - Includes a smart synthetic Canvas/Audio stream fallback & **Demo Connect** mode so voice/video calls work cleanly even on PCs without a webcam/microphone!
- **Display & Accessibility**: Native Light / Dark / System theme switching inside Account settings, keyboard-accessible native `<dialog>` modals, and live **CSE444 Architecture Inspector**.

---

## Software Architecture & 8 Design Patterns (CSE444)

Architectural style: **Layered N-Tier Architecture + Event-Driven Real-Time + MVC/Repository**.

| # | Design Pattern | Source File(s) | Purpose |
|---|---|---|---|
| 1 | **Singleton** | `src/config/DatabaseManager.js` | Single shared SQLite connection & schema lifecycle |
| 2 | **Adapter** | `src/config/DatabaseManager.js` | Adapts native `node:sqlite` and `sql.js` WASM behind one unified SQL API |
| 3 | **Repository** | `src/repositories/*.js` (7 files) | Decouples SQLite persistence from business logic & HTTP routes |
| 4 | **Factory Method** | `src/patterns/MediaUploadFactory.js`, `NotificationFactory.js` | Dynamically builds domain-specific upload handlers & notifications |
| 5 | **Observer (Pub/Sub)** | `src/patterns/EventBus.js`, `src/realtime/SocketServer.js` | Broadcasts live feed, chat, friend, and notification events over Socket.IO |
| 6 | **Strategy** | `src/patterns/FeedRankingStrategy.js` | Switches News Feed ranking dynamically (`Most Recent`, `Top Posts`, `Friends First`) |
| 7 | **Chain of Responsibility** | `src/middleware/authMiddleware.js` | Sequential auth token verification, upload handling, and centralized error responses |
| 8 | **Facade** | `public/js/api.js`, `public/js/rtc.js` | Wraps REST/multipart uploads and complex WebRTC peer negotiation into clean APIs |

See the complete academic report in [`docs/CSE444_Project_Report.md`](docs/CSE444_Project_Report.md) and print-ready PDF version [`docs/CSE444_Project_Report.html`](docs/CSE444_Project_Report.html).

---

## Quick Start (Local)

```bash
npm install
npm start
```

Or on Windows, double-click **`start.bat`**. Then open **http://localhost:3000**.

### Run Automated Tests

```bash
npm test
```

---

## GitHub Repository & Live Deployment (Vercel)

- **GitHub Repository:** https://github.com/Spriha1190/cse444-facebook-clone
- **Live Website Link (Vercel):** https://cse444-facebook-clone.vercel.app/
- **Mini Project Report (PDF, Full Format):** [`docs/CSE444_Mini_Project_Report_0242310005101302.pdf`](docs/CSE444_Mini_Project_Report_0242310005101302.pdf)
- **Assignment Report (PDF):** [`docs/CSE444_Assignment_Report_0242310005101302.pdf`](docs/CSE444_Assignment_Report_0242310005101302.pdf)

### Deploy Live on Render.com (Free Tier)

This project already includes **`render.yaml`** and **`Dockerfile`**:

1. Go to [https://render.com](https://render.com) and sign in with GitHub (`Spriha1190`).
2. Click **New + → Blueprint** (or **Web Service**), and select `Spriha1190/cse444-facebook-clone`.
3. Render automatically detects `render.yaml` (`npm install`, `node src/server.js`, health check `/api/health`).
4. Click **Apply / Create Web Service** — within ~2 minutes you will get a permanent live HTTPS URL (e.g. `https://cse444-facebook-clone.onrender.com`) with full WebSockets & WebRTC support!
