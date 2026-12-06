# Galene Call

A professional Progressive Web App for 1-to-1 voice and video calls built on top of [Galene](https://github.com/jech/galene). It provides a phone-like experience with real Web Push ringing, fixed room links, and a minimal custom backend for call coordination.

## Product Goal

Build a 1-to-1 audio/video calling system as a web app / PWA with the ability for the second party to receive a real ring notification even when the app is closed.

### Usage Model
- Each pair of users has a **fixed room link**
- A call starts with the Call button
- The second user receives a Web Push notification and can Accept or Reject
- After Accept, both parties join the same fixed Galene room and media connects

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
1. On day one, user A clicks "Create call room"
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
| Online status      | Separate phase                                |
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
- Online
- In call
- Offline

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

## Expected Starting Point

Development starts with **Phase 1**:
- Scaffold React PWA frontend
- Scaffold Go + SQLite backend
- Connect to Galene for media
- Fixed room link creation
- Full Call + Push + Accept/Reject flow
- Real audio/video call between two people

---

All code must be clean, standard, and review-ready.
