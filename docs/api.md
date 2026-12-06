# HTTP API

The Go backend coordinates calls. It does not carry audio or video. Clients talk to Galene for media.

Base URL in development is `http://localhost:8080`. Behind the frontend proxy, the same routes are on the site origin under `/api/`.

JSON uses `snake_case`. A few responses also include the original camelCase fields (`callId`, `status`, `deviceId`, `link`, `galeneGroup`) so the Phase 1 client keeps working. New code should read the snake_case fields.

Times are UTC strings in RFC 3339 (`2026-12-06T12:00:00Z`).

Errors are JSON:

```json
{"error": "not found"}
```

| Status | Meaning |
| --- | --- |
| 400 | Malformed body, or a room name that is too long or contains control characters |
| 401 | Missing or unknown device token |
| 403 | Authenticated, but not allowed (not a member, or the wrong device) |
| 404 | Unknown room, call, or device |
| 409 | Illegal call transition, or a call is already active in the room |
| 500 | Server error |

`Cache-Control: no-store` is set on API responses.

## Auth

There is no password account. A **device token** authorizes requests. A **user id** ties a person's devices together.

`POST /api/devices` returns `token` and sets an `HttpOnly` cookie:

| Cookie | Value |
| --- | --- |
| Name | `gc_token` |
| Path | `/` |
| SameSite | `Lax` |
| Secure | Set when the request is HTTPS (`X-Forwarded-Proto: https` or TLS) |
| Max-Age | 1 year |

Send the token on later requests in either of these ways:

- `Authorization: Bearer <token>`
- the `gc_token` cookie, which the browser attaches automatically

A service worker on the same origin can call `POST /api/calls/{id}/accept` (and reject / cancel) with `fetch` and no extra headers. The cookie is included. If the worker is not same-origin, the page should hand it the `token` from registration (for example with `postMessage`) and the worker sends `Authorization`. Do not put the token in the push payload.

`user_id` is a stable id for one person. Store it on the client and send it when registering another device. Anyone who has the user id can attach a device to that user, so treat it as a secret. It is 32 hex characters when the server generates it. The device token, not the user id, authorizes a request.

Re-registering a device that already has a token requires that token. The first registration of a migrated device (no token stored yet) claims it and returns a new token.

## Constants

| Name | Value | Meaning |
| --- | --- | --- |
| Ring timeout | 45s | A `ringing` call becomes `missed`. Push TTL is the same |
| Sweep | every 5s | How often the server applies the ring timeout |
| Heartbeat | every 25s | What the client should send. Also send one on `visibilitychange` |
| Offline TTL | 60s | `last_seen` older than this is `offline` |
| Room name | 64 characters | Trimmed. Empty becomes `null` |
| Galene group size | 8 clients | `max-clients` written into the group file |

Presence is **polling only**. There is no presence WebSocket and no server-sent event stream.

## Devices

### `POST /api/devices`

Register or update this browser. No auth required the first time. Joining a room (`room_id`) records membership: the first member is `creator`, later members are `joined`.

```json
{
  "device_id": "optional, 8–64 of [A-Za-z0-9_-]",
  "user_id": "optional, same shape, to attach this device to an existing user",
  "room_id": "optional room id or code",
  "name": "display name",
  "subscription": {
    "endpoint": "https://push.example/...",
    "keys": {"p256dh": "...", "auth": "..."}
  }
}
```

`deviceId`, `userId`, and `roomId` are accepted as aliases. Omit `subscription` to leave a stored subscription unchanged. Send `"subscription": null` to clear it. A subscription object must include `endpoint`.

Response `200`:

```json
{
  "device_id": "...",
  "deviceId": "...",
  "user_id": "...",
  "token": "present only when a new token is issued"
}
```

### `POST /api/devices/{id}/heartbeat`

Auth required. The token must belong to `{id}`. Updates `last_seen`. Call this about every **25 seconds** while the app is open and visible — on the contacts list as well as on a call — and again when the page becomes visible. `last_seen` is per device, so one heartbeat updates presence in every room that person belongs to.

`200`:

```json
{"device_id": "...", "last_seen": "2026-12-06T12:00:00Z"}
```

`last_seen` is also updated when the device registers and when it performs a call action. Ordinary GETs do not count as heartbeats.

### `DELETE /api/devices/{id}/subscription`

Auth required, and only for that device. Clears the push subscription. Idempotent. `204` with an empty body.

## Rooms

A room is a fixed link. The id and the code are the same 16 hex characters. Several people can join; Galene allows up to 8. One-to-one is the normal case (exactly one other member).

### `POST /api/rooms`

Body is optional.

```json
{"name": "Kitchen"}
```

`name` is trimmed, at most 64 characters, and must not contain control characters. Omit it, or send null or blanks, to leave the room unnamed.

Auth is optional. When a token is present, that user is the `creator`. When it is not, the room has no member until someone opens it or registers into it; the first of those becomes `creator`.

`201`:

```json
{
  "id": "ab12cd34ef567890",
  "code": "ab12cd34ef567890",
  "name": "Kitchen",
  "creator_name": "Mostafa",
  "url": "/c/ab12cd34ef567890",
  "link": "/c/ab12cd34ef567890",
  "galene_group": "call-ab12cd34ef567890",
  "galeneGroup": "call-ab12cd34ef567890",
  "created_at": "2026-12-06T12:00:00Z"
}
```

`name` is `null` when unset. It is an optional label, not a person's name. `creator_name` is the creator's display name, copied from the newest non-empty device name of the member with role `creator`. It is `null` when that person has no device name yet. The two fields are independent: renaming `name` does not change `creator_name`, and updating a display name (device registration) does not change `name`.

Clients show the other person's name. The person who opens a link uses `creator_name` (or `peer.name` once both have joined). The creator uses `peer.name` after the other person has registered. `url` and `link` are the same path. The shareable page is `/c/{code}` (`Room` in the current frontend).

Creating a room writes `GALENE_GROUPS_DIR/{galene_group}.json`. See [Galene group permissions](#galene-group-permissions).

### `GET /api/rooms/{id}`

`{id}` may be the room id or the code. `200` is the same object as create.

If the request is authenticated, the user is recorded as a member (`joined`, or `creator` when the room has none). This is how opening a link joins the room. It does not bump `last_activity`.

### `PATCH /api/rooms/{id}`

Auth required. Caller must already be a member.

```json
{"name": "New name"}
```

`name` is required. A blank name clears it (`null`). Same validation as create. `200` returns the room object.

### `GET /api/me/rooms`

Auth required. Lists every room the current user belongs to, newest activity first. This follows the user id, so another device registered with the same `user_id` sees the same list.

`200`:

```json
[
  {
    "id": "ab12cd34ef567890",
    "name": "Kitchen",
    "creator_name": "Mostafa",
    "url": "/c/ab12cd34ef567890",
    "role": "creator",
    "last_activity": "2026-12-06T12:00:00Z",
    "peer": {
      "user_id": "...",
      "name": "Bob",
      "status": "online",
      "last_seen": "2026-12-06T12:00:00Z"
    }
  }
]
```

`role` is `creator` or `joined`. `creator_name` is the same field as on the room object: the creator's display name, not the room label.

`peer.name` is the other person's display name (their newest device name). `peer` is present only for a 1-to-1 room, so each side's contact title should prefer `peer.name`, then `creator_name` for someone who joined, and a neutral placeholder for the creator until the other person exists. A room `name` is not that title.

`peer` is the other member when the room has exactly one other user. It is `null` when there is nobody else, or when there are two or more other users (a group). `peer.status` uses the same rules as the devices list below, for **this room only**. `call_id` is present only when `status` is `in_call`. `last_seen` is the newest of that user's devices, or `null`.

`last_activity` moves when a call in the room is started or changes state, for every member.

### `GET /api/rooms/{id}/devices`

Auth required. Caller must be a member. One row per device of every member.

`200`:

```json
[
  {
    "device_id": "...",
    "user_id": "...",
    "name": "Alice",
    "status": "online",
    "last_seen": "2026-12-06T12:00:00Z"
  }
]
```

`status` is `online`, `in_call`, or `offline`.

- `in_call` when that user is in an **accepted** call in this room (caller or callee), or is the **caller** of a call that is still `ringing`. The callee of a ringing call stays `online` or `offline` from their heartbeat. `in_call` wins over the TTL, including when `last_seen` is stale. `call_id` is included only then.
- `online` when `last_seen` is within **60 seconds** and the user is not `in_call` here.
- `offline` otherwise, including when `last_seen` is null.

Poll this while a room is on screen (about every 15 seconds is enough, plus once after a call action). Nothing is pushed.

### `GET /api/rooms/{id}/incoming`

No auth required. The ringing call in the room, or `{}` when there is none. If the caller is authenticated, their own ringing call is hidden so a refresh does not look like an incoming call.

When a call is ringing, the body is the call object below plus `"call_id"`. The Phase 1 client reads `callId` and `status`.

## Calls

Call object:

```json
{
  "id": "...",
  "room_id": "...",
  "caller_id": "user id",
  "callee_id": "user id or null",
  "state": "ringing",
  "created_at": "2026-12-06T12:00:00Z",
  "updated_at": "2026-12-06T12:00:00Z",
  "callId": "...",
  "status": "ringing"
}
```

`state` / `status` is one of `ringing`, `accepted`, `rejected`, `missed`, `cancelled`, `failed`.

`caller_id` and `callee_id` are user ids. `callee_id` is null until someone accepts or rejects.

### State machine

| From | To | Who |
| --- | --- | --- |
| `ringing` | `accepted` | A member who is not the caller |
| `ringing` | `rejected` | A member who is not the caller |
| `ringing` | `cancelled` | The caller |
| `ringing` | `missed` | The server, 45s after `created_at` |
| `ringing` | `failed` | Any member |
| `accepted` | `cancelled` | Any member (hang up) |
| `accepted` | `failed` | Any member |

Repeating the action that matches the current state returns `200` and the current object. That includes a late duplicate (for example accept after the call is already accepted). A different action on a terminal state returns `409`:

```json
{"error": "invalid transition", "state": "rejected"}
```

Unknown id is `404`. No token is `401`. A token whose user is not a member of the room is `403`.

Only one `ringing` or `accepted` call may exist in a room. Starting another returns `409` with `error` `call in progress`, plus `call_id` and `state`. Starting again as the same caller while your call is still `ringing` returns that call with `200`.

### `POST /api/calls`

Auth required. The caller is added as a member if they were not one yet.

```json
{"room_id": "..."}
```

`roomId` is accepted as an alias. `201` returns the call object (`state` `ringing`). Other members with a push subscription get an `incoming_call` notification.

### `GET /api/calls/{id}`

No auth. The id is unguessable. `200` is the call object. Use this to poll while calling.

### `POST /api/calls/{id}/accept`

### `POST /api/calls/{id}/reject`

### `POST /api/calls/{id}/cancel`

### `POST /api/calls/{id}/fail`

Auth required (Bearer or `gc_token`). Empty body. These are the routes a notification action should call.

`200` returns the updated call object. `409` and `404` are as above.

`cancel` from `ringing` tells the other devices with `call_cancelled`. `missed` tells them with `call_missed`. Accept and reject are observed by polling.

## Web Push

`GET /api/vapid-public` with no auth:

```json
{"publicKey": "..."}
```

Use it as `applicationServerKey` when subscribing. Subscribe, then `POST /api/devices` with the subscription JSON.

Outgoing pushes use VAPID, urgency `high`, TTL **45** seconds (the ring timeout), and a `Topic` equal to the call id so a later push can replace a pending one.

A subscription is deleted when the push service responds **404** or **410**.

### Payload

```json
{
  "type": "incoming_call",
  "call_id": "...",
  "room_id": "...",
  "caller": {"id": "user id", "name": "Alice"},
  "url": "/room/ab12cd34ef567890?call=...",
  "created_at": "2026-12-06T12:00:00Z",
  "expires_at": "2026-12-06T12:00:45Z"
}
```

`type` is `incoming_call`, `call_cancelled`, or `call_missed`. `url` is exactly `/room/{room_id}?call={call_id}` (room id, not a separate code). `caller.name` may be an empty string. `expires_at` is `created_at` plus 45 seconds.

The service worker should show the ringing notification with:

```js
{
  requireInteraction: true,
  vibrate: [200, 100, 200, 100, 200],
  tag: call_id,
  renotify: true,
  actions: [
    { action: "accept", title: "Accept" },
    { action: "reject", title: "Reject" }
  ]
}
```

Use the same `tag` for `call_cancelled` and `call_missed` and omit the actions, so those notifications replace the ringing one.

Notification actions, with credentials included (same-origin cookie or `Authorization`):

| Action | Request |
| --- | --- |
| `accept` | `POST /api/calls/{call_id}/accept` |
| `reject` | `POST /api/calls/{call_id}/reject` |
| default click | open `url` (`/room/{room_id}?call={call_id}`) |

The caller cancels with `POST /api/calls/{call_id}/cancel` from the page, not from the callee's notification.

## ICE

### `GET /api/ice-servers`

No auth required. A token, when sent, is only used to put the user id into a short-lived TURN username. The body is an `RTCIceServer[]` array:

```json
[
  {"urls": "stun:stun.l.google.com:19302"}
]
```

With an external TURN server configured:

```json
[
  {"urls": "stun:stun.l.google.com:19302"},
  {
    "urls": ["turn:turn.example.com:3478", "turns:turn.example.com:5349"],
    "username": "1733486400:user-id",
    "credential": "base64-hmac"
  }
]
```

`urls` is a string when there is one URL and an array when there are several. Pass the objects through to `RTCPeerConnection` or return them from `ServerConnection.onpeerconnection`.

When `TURN_URLS` is unset, the array is **STUN only**. It is not empty, and it does not include Galene's built-in TURN server. That server is separate: Galene puts it on the `joined` message as `rtcConfiguration`, and `protocol.js` uses it unless `onpeerconnection` replaces it.

External TURN credentials:

- `TURN_SECRET` set: coturn `use-auth-secret` style. `username` is `<unix-expiry>:<user id or galene>`, `credential` is base64(HMAC-SHA1(secret, username)). Lifetime defaults to 1 hour (`TURN_CREDENTIAL_TTL`).
- Otherwise `TURN_USERNAME` / `TURN_PASSWORD` are sent as static credentials.
- If both a secret and static credentials are set, the secret wins.

## Galene group permissions

The backend does **not** proxy Galene's WebSocket. The frontend nginx proxies `/galene/` (including the upgrade on `/galene/ws`) to Galene. Clients connect to `ws(s)://{host}/galene/ws`.

Each room gets a group file:

```json
{
  "wildcard-user": {
    "password": {"type": "wildcard"},
    "permissions": "present"
  },
  "public": false,
  "max-clients": 8
}
```

`present` is Galene's named permission for an ordinary participant. Galene expands it to `present` and `message`, which is what allows publishing audio and video. It does not include `op` or `admin`.

`wildcard-user` applies to every username, so both people in a 1-to-1 call (and any later member, up to 8) can publish. It is not limited to the room creator. The password type `wildcard` accepts any password, including an empty one. The unlisted group name (`call-` plus 16 hex characters) is the capability. `public` is false, so Galene does not list the room on its landing page.

Join with `protocol.js`:

```js
sc.join(galeneGroup, username, password)
```

Any username and any password receive `present`.

## Galene and deployment

### proxyURL

`galene/config.json` in the repo is the dev default:

```json
{"writableGroups": true, "proxyURL": "http://localhost/galene/"}
```

The Galene image does not keep that file across restarts of the data volume. `galene/entrypoint.sh` writes `/app/data/config.json` on every start:

| Environment | Resulting `proxyURL` |
| --- | --- |
| `GALENE_PROXY_URL` | Used as-is. This is the full external URL, including the `/galene/` path |
| else `PUBLIC_ORIGIN` | Trailing slashes stripped, then `/galene/` appended. `https://calls.example.com` becomes `https://calls.example.com/galene/` |
| neither | `http://localhost/galene/` |

`GALENE_PROXY_URL` wins when both are set. `PUBLIC_ORIGIN` is the site origin with no path. Use `GALENE_PROXY_URL` when Galene is not mounted at `/galene/`.

`writableGroups` stays true so this entrypoint's file matches what Galene expects. Hand edits to `config.json` inside the volume are replaced on the next start.

### Built-in TURN

Galene's `-turn` flag defaults to `auto`, which listens on **TCP and UDP 1194**. This stack does not ship `data/ice-servers.json`, so Galene starts that built-in server. `docker-compose.yml` publishes `1194/tcp` and `1194/udp`. Media does not go through Caddy or nginx; clients send TURN to the host's port 1194.

Leave the published port at 1194. Galene tells clients the port it bound. Remapping the host port without changing Galene's listen port makes the advertised address wrong.

| `GALENE_TURN_ADDRESS` | Behavior |
| --- | --- |
| unset, or `auto` | Listen on `:1194` and advertise a public address Galene can see |
| empty | Built-in TURN off. The published 1194 port is unused |
| `203.0.113.1:1194` | Listen on port 1194 and advertise that address. Use this when the container only has a private bridge address |

Inside Docker, `auto` often finds no public address and Galene logs a TURN error without exiting. Set `GALENE_TURN_ADDRESS` to the host's public IP and port 1194, and open UDP and TCP 1194 on the host firewall.

`/api/ice-servers` does not reflect this built-in server. With no `TURN_URLS`, that endpoint stays STUN-only. Galene's own `joined.rtcConfiguration` is what carries the built-in TURN credentials (a random password Galene generates at startup).
