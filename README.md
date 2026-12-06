# Galene Call

A professional Progressive Web App for 1-to-1 voice and video calls built on top of [Galene](https://github.com/jech/galene). It provides a phone-like experience with real Web Push ringing, fixed room links, and a minimal custom backend for call coordination.

## Product Goal

Build a 1-to-1 audio/video calling system as a web app / PWA with the ability for the second party to receive a real ring notification even when the app is closed.

### Usage Model
- Each pair of users has a **fixed room link**
- A call starts with the Call button
- The second user receives a Web Push notification and can Accept or Reject
- After Accept, both parties join the same fixed Galene room and media connects

## Getting Started

### Production (recommended — one command)
```bash
# Optional: set VAPID keys in docker-compose.yml or a .env file
docker compose up --build -d
```
- Frontend: http://localhost
- Backend API: http://localhost:8080
- Galene (plain HTTP): http://localhost:8443
- Galene built-in TURN: TCP and UDP port 1194

Place Galene group JSON files in `galene-groups/` if you need pre-created rooms.

Galene's `proxyURL` defaults to `http://localhost/galene/`. Set `GALENE_PROXY_URL` to the public URL of the `/galene/` proxy (for example `https://calls.example.com/galene/`), or set `PUBLIC_ORIGIN` to the site origin and the container entrypoint appends `/galene/`. The entrypoint rewrites `data/config.json` on each start. See [docs/api.md](docs/api.md#galene-and-deployment).

### Lightsail Testing (no domain, low memory)
See [LIGHTSAIL.md](LIGHTSAIL.md) for a lightweight HTTP-only setup suitable for a 512 MB Lightsail instance.

### Development
#### Prerequisites
- Go 1.22+
- Node.js 18+
- A running Galene server (see https://galene.org)

#### Backend
```bash
cd backend
go mod tidy
go run main.go
```

HTTP API: [docs/api.md](docs/api.md).

#### Frontend
```bash
cd frontend
cp .env.example .env   # optional, set VITE_GALENE_URL
npm install
npm run dev
```

#### Galene
Start Galene and ensure groups named `call-<code>` exist. The backend writes those files into `GALENE_GROUPS_DIR` (default `/galene-groups`) when a room is created. Point Galene's `-groups` directory at the same folder.

The browser does not open Galene's port directly. It uses the same origin:

- WebSocket: `/galene/ws` (Galene's `/ws`)
- Group status: `/galene/group/<name>/.status`

`npm run dev` proxies `/galene` to `GALENE_PROXY_TARGET` (default `http://127.0.0.1:8443`). Production nginx does the same; see `frontend/nginx.conf`. The proxy must forward the browser's `Host` header. Galene rejects the websocket when that host does not match the page `Origin`.

### Media ports

Compose publishes Galene HTTP on TCP 8443 and the RTP mux on UDP 8443 (`-udp-range 8443`). Forward UDP 8443 on the firewall. Built-in TURN is `GALENE_TURN_ADDRESS` (default `auto`, port 1194). In Docker set it to `PUBLIC_IP:1194`. `GET /api/ice-servers` is STUN unless `TURN_URLS` is set; it does not replace Galene's `joined` ICE list. See [docs/media.md](docs/media.md).

## How to Use (Phase 1)

1. Open the app, enter your name, then tap **New contact**.
2. Share the generated link (`/c/<code>`) once. They see your name; after they open it, you see theirs.
3. Both users open the link and allow notifications + camera/microphone.
4. One user clicks **Call**.
5. The other receives a Web Push notification (even if the app is closed) and can **Accept** or **Reject**.
6. On Accept, both join the Galene room and media connects.
7. Use Mute / Camera / End Call controls during the call. On a desktop keyboard, M mutes, V toggles the camera, and Escape twice ends the call (or Escape, then Enter). A single Escape does not hang up.
8. Unanswered calls become **Missed** after 45 seconds.

## How It Works (Phase 1)

### System Architecture

```mermaid
graph TD
    subgraph Frontend["React PWA (Vite)"]
        UI[Call UI<br/>Calling / Incoming / Active]
        SW[Service Worker<br/>Web Push Handler]
        MediaClient[Galene Media Client<br/>protocol.js]
    end

    subgraph Backend["Go + SQLite"]
        API[Call Coordination API]
        DB[(SQLite)]
        Push[VAPID Web Push]
    end

    subgraph Media["Galene Server"]
        SFU[WebRTC SFU]
        Rooms[Media Rooms]
    end

    UI --> API
    SW --> API
    API --> DB
    API --> Push
    Push --> SW
    MediaClient --> SFU
    SFU --> Rooms

    style Frontend fill:#1e3a8a,stroke:#60a5fa,color:#fff
    style Backend fill:#065f46,stroke:#34d399,color:#fff
    style Media fill:#7c2d12,stroke:#fb923c,color:#fff
```

### Call Flow

```mermaid
sequenceDiagram
    participant A as User A (Caller)
    participant FE_A as Frontend A
    participant BE as Go Backend
    participant Push as Web Push
    participant FE_B as Frontend B
    participant B as User B (Callee)
    participant Galene as Galene SFU

    A->>FE_A: Click Call
    FE_A->>BE: POST /api/calls
    BE->>BE: Create session (ringing)
    BE->>Push: Send incoming-call notification
    Push->>FE_B: Web Push
    FE_B->>B: Show Incoming Call UI
    B->>FE_B: Accept
    FE_B->>BE: POST /api/calls/{id}/accept
    BE->>BE: Update status to accepted
    FE_A->>BE: Poll status → accepted
    FE_A->>Galene: Join fixed room (media)
    FE_B->>Galene: Join fixed room (media)
    Galene-->>FE_A: Audio/Video streams
    Galene-->>FE_B: Audio/Video streams

    Note over A,B: During call: Mute / Camera / End Call
```

### Key Features (Phase 1)

| Feature                  | Handled By          | Notes                              |
|--------------------------|---------------------|------------------------------------|
| Fixed room link          | Backend + Frontend  | Persistent link mapped to Galene group |
| Real ringing (Web Push)  | Backend (VAPID)     | Works even when app is closed      |
| Accept / Reject / Cancel | Backend + Frontend  | Full session state machine         |
| Audio + Video            | Galene SFU          | Via custom frontend using protocol.js |
| Mute / Camera / End      | Frontend            | Standard call controls             |
| Missed / Timeout         | Backend             | Automatic state transition         |

## Core Technical Foundation

The project is built on **Galene**:
- Media server (SFU / WebRTC)
- Room management
- Audio and video streaming

**Important**: The default Galene frontend is **not** used. We build a custom React frontend. Galene is used only as the media engine.

Galene has a "join room" model, not a full telephony model. Therefore, ringing, notifications, Accept/Reject flow, and fixed session links are implemented by us on top of Galene.

## Architecture

### 1. Galene
**Responsible for:**
- WebRTC / SFU
- Media rooms
- Audio and video streams

**Not responsible for:**
- Telephony-style ringing
- Web Push notifications
- Application-level online status
- Product-level fixed room links

### 2. Frontend (PWA)
**Stack**: React + Vite (PWA)

**Responsible for:**
- Entry / start UI
- Creating or displaying the fixed room link
- Call button
- Calling / Incoming Call screens
- Accept / Reject
- Active call screen
- Mute / Camera On-Off / End Call
- Receiving Web Push and opening the call flow

### 3. Small Custom Backend
**Stack**: Go + SQLite

**Responsible only for call coordination:**
- Creating fixed room / link
- Registering users / devices
- Storing Web Push subscriptions
- Creating call sessions
- Sending "incoming call" notifications
- Managing session state: `ringing` / `accepted` / `rejected` / `missed` / `cancelled` / `failed`

**Not responsible for:**
- Sending video/audio
- SFU
- Replacing Galene

**Key decision**: The backend is written by us. No dependency on Firebase, OneSignal, or similar third-party push services. We use our own VAPID Web Push.

## Why a Backend Is Needed

A pure frontend approach with a fixed link allows a call to happen, but leaves a critical problem: the two people have no other channel to know when the other is ready to receive a call.

Rejected or insufficient approaches:
- Fake ring when the second user opens the page → not practical
- Using Galene chat for ringing signal → only works if the other party is already connected to the room
- PWA alone → Galene messages do not arrive when the app is closed

**Conclusion**: Real notification when the app is closed requires Web Push. Secure and correct Web Push requires a server-side layer. Therefore we build a small custom backend for notifications and signaling; media remains on Galene.

## Product Workflow

### Creating the Fixed Link
1. On day one, user A clicks "Create contact"
2. The system creates a fixed link, e.g. `https://app.example.com/c/a8f3k2`
3. Behind the scenes this link is mapped to a Galene room
4. A sends the link to B (only the first time, via any channel)
5. The link remains fixed and is reused for all future calls

No system administrator is needed to create a link for every call.

### Starting a Call
1. User A clicks Call
2. Backend creates a call session
3. Web Push notification is sent to B
4. A sees the "Calling…" screen (with Cancel option)

### Receiving a Call
1. B receives the notification
2. Accept → joins the same fixed link and media connects
3. Reject → call is rejected
4. Timeout with no answer → Missed

### During the Call
- Audio and video
- Mute
- Camera on/off
- End Call

### Ending a Call
Final states:
- Answered
- Rejected
- Missed
- Cancelled
- Failed

## Product Decisions

| Topic              | Decision                                      |
|--------------------|-----------------------------------------------|
| Call type          | 1-to-1 only (small groups 3–6 may be added later) |
| Call experience    | Phone-like: Ring + Accept/Reject              |
| Platform           | Web + mobile browser as PWA                   |
| Authentication v1  | Lightweight: simple name/identifier + fixed link |
| Online status      | Heartbeats on the call backend (online / in a call / offline) |
| Text chat          | Separate phase                                |
| Screen sharing     | Separate phase                                |
| Recording          | Separate phase                                |

## Phases

### Phase 1 — Complete 1-to-1 Call
- Fixed room link creation
- Galene integration for media
- Audio and video
- Mute / Camera / End Call
- Web Push (VAPID)
- Ringing
- Accept / Reject / Timeout / Cancel
- States: Missed / Rejected / Cancelled / Failed

### Phase 2 — Online Status
Implemented. Each open room page heartbeats `POST /api/presence` every 8 seconds. `GET /api/rooms/{code}/presence` reports the other device as `online`, `incall`, or `offline` (no heartbeat for 20 seconds). See `backend/README.md`.

### Phase 3 — Text Chat

### Phase 4 — Screen Sharing

### Phase 5 — Call Recording

## Out of Scope for Initial Version

The following must not enter Phase 1 unless started separately:
- Text chat
- Screen sharing
- Recording
- Advanced full history
- Large groups / online classroom
- Complex organizational accounts

## Confirmed Tech Stack

- **Media**: Galene
- **Frontend**: React PWA (Vite + React)
- **Call coordination backend**: Go
- **Database**: SQLite
- **Notifications**: Self-hosted Web Push (VAPID), no third-party service

## Important Design Principles

1. Do not make large changes to Galene; use it as a media engine.
2. Replace the Galene frontend, do not extend its UI.
3. Keep our backend small: only signaling, notification, and room-link management.
4. Room links are fixed, not one-time links per call.
5. Real ringing comes only via Web Push, not via Galene chat.
6. Version 1 focuses on stability of the 1-to-1 call path.

---

All code must be clean, standard, and review-ready.
