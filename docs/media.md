# Media across NAT

The call path (join, publish, render) lives on the media branch. This document is what that path does not configure: how a phone on another network reaches Galene, and what the backend must expose.

Same-machine calls only need UDP 8443 (Galene is started with `-udp-range 8443`). Across NAT, host candidates inside Docker are private addresses such as `172.17.0.x`. Those calls need a TURN server the phone can reach.

## What the browser already does

`frontend/src/lib/galeneSession.ts`:

- Connects to `ws(s)://<page-host>/galene/ws`. It does not dial the `endpoint` in `.status`.
- Joins with `join(group, username, '')`. The empty string is the password. The group file's wildcard password matches it.
- After `onjoined` with `present`, sends `request({ '': ['audio', 'video'] })` and publishes a send-only `camera` stream.
- Attaches the third `ondowntrack` argument (the `MediaStream`) to a muted `<video>` and a separate unmuted `<audio>`. `play()` failure shows "Tap to hear".
- Before connecting, `GET /api/ice-servers`. A non-empty list is passed to `RTCPeerConnection` first, then whatever Galene included in the `joined` message. `404`, a network error, or `[]` leaves Galene's list unchanged.

Vite (`GALENE_PROXY_TARGET`, default `http://127.0.0.1:8443`) and nginx both strip `/galene` and forward the browser `Host` header. Do not set `changeOrigin` on that proxy: Galene rejects the WebSocket when `Host` and the page `Origin` disagree.

| Browser | Galene |
| --- | --- |
| `/galene/ws` | `/ws` |
| `/galene/group/<name>/.status` | `/group/<name>/.status` |
| `/api/ice-servers` | this backend |

## Group name and join credentials

Creating a room writes `groups/call-<code>.json`, where `<code>` is the room id (8 hex digits). The room JSON field `galeneGroup` is `call-<code>`. The file is:

```json
{
  "wildcard-user": {
    "password": { "type": "wildcard" },
    "permissions": "present"
  },
  "public": true
}
```

`present` is a named set. Galene expands it to `["present", "message"]` in `joined`. `present` is what allows publishing. Both participants use that wildcard user. Usernames are `u` plus up to 16 alphanumeric characters of the device id (`galeneUsername`). They must not both be the literal `join`.

`protocol.js` `join(group, username, credentials)`:

- Today: `credentials` is `''` (wildcard password).
- A Galene stateful token, if the backend issues one later, is `credentials: { type: 'token', token: '<token>' }`. The token's permissions must include `present`. This client does not send a token; the wildcard user is the contract that works now.

`GALENE_GROUPS_DIR` (default `/galene-groups`) must be the directory Galene reads (`-groups`, `/app/groups` in Compose).

## `GET /api/ice-servers`

`200` `application/json`. Either a bare array or `{ "iceServers": [ ... ] }` is accepted. Each entry:

```json
{
  "urls": ["turn:turn.example.org:443", "turn:turn.example.org:443?transport=tcp"],
  "username": "1700086400:galene",
  "credential": "<base64>"
}
```

`urls` may be a string. `username` and `credential` are optional (STUN-only).

The handler reads:

| Variable | Role |
| --- | --- |
| `TURN_URLS` | Comma-separated `stun:` / `turn:` URLs. Unset returns `[]` |
| `TURN_SECRET` | coturn `use-auth-secret`. Username is `<unix expiry>` or `<expiry>:<TURN_USERNAME>`. Credential is base64(HMAC-SHA1(secret, username)). Lifetime is 24 hours |
| `TURN_USERNAME` / `TURN_CREDENTIAL` | Static password when `TURN_SECRET` is unset |

Coturn must use the same secret. The browser receives a normal password, not Galene's `credentialType: "hmac-sha1"` form.

## Built-in Galene TURN

The image entrypoint keeps `-http :8443 -insecure -udp-range 8443`. It passes `-turn` only when asked:

| Variable | Effect |
| --- | --- |
| unset | Galene's default `-turn auto` (no public IPv4 in Docker means TURN stays off) |
| `GALENE_PUBLIC_IP` | `-turn <ip>:1194` |
| `GALENE_TURN=off` | `-turn ""` |
| `GALENE_TURN=host:port` | that address |
| `GALENE_TURN=auto` | `:1194`, or `<GALENE_PUBLIC_IP>:1194` |
| `GALENE_UDP_RANGE` | default `8443` |
| `GALENE_PROXY_URL` | written to `data/config.json` each start. Default `http://localhost/galene/`. Public host: `https://<host>/galene/` |

Ports:

| Port | Proto | Why |
| --- | --- | --- |
| 80, 443 | TCP | Caddy: the app and the WebSocket |
| 8443 | TCP | Galene HTTP, reached by nginx as `galene:8443` |
| 8443 | UDP | RTP mux (`-udp-range 8443`) |
| 1194 | TCP and UDP | TURN control, only if `-turn` is on |
| ephemeral UDP (often 32768-60999) | UDP | TURN relay sockets. Publishing 1194 is not enough |

Galene's built-in TURN refuses 10/8, 172.16/12, and 192.168/16, so `-turn :1194` does nothing on a Docker bridge or a Lightsail instance whose interface IP is private. Set `GALENE_PUBLIC_IP` to the address clients use.

Relay allocations bind extra UDP ports inside the container. On a bridge network those ports are not published, so a phone cannot send media to them. For the built-in server, run Galene with host networking and point nginx at `127.0.0.1:8443` (the Compose file uses the `galene` DNS name, which host networking removes), and open UDP 8443, UDP/TCP 1194, and the ephemeral UDP range on the security group. An external coturn (`TURN_URLS` + `TURN_SECRET`) avoids that: the relay is not inside the Galene container.

`galene/ice-servers.json.example` is the file Galene itself reads as `data/ice-servers.json`. If that file exists, `-turn auto` does not start the built-in server; an explicit `-turn <public>:1194` still does, and Galene prefers the file. Putting TURN only in that file also works, because this client uses the `joined` `rtcConfiguration` when `/api/ice-servers` is empty.
