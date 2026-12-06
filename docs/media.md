# Media across NAT

The call path (join, publish, render) is on the media branch. Signaling, group files, `GET /api/ice-servers`, `proxyURL`, and Galene's built-in TURN port are on the backend branch. This note is how those pieces fit, plus the RTP port the backend branch does not publish.

## Browser

`frontend/src/lib/galeneSession.ts`:

- Connects to `ws(s)://<page-host>/galene/ws`. It does not dial the `endpoint` inside `.status`.
- Joins with `join(group, username, '')`. The empty string is the password. The wildcard password matches it.
- After `onjoined` includes `present`, sends `request({ '': ['audio', 'video'] })` and publishes a send-only `camera` stream.
- Attaches the third `ondowntrack` argument (the `MediaStream`) to a muted `<video>` and a separate unmuted `<audio>`. A failed `play()` shows "Tap to hear".
- Before `connect`, `GET /api/ice-servers`. A parsed list is placed in front of `joined.rtcConfiguration.iceServers` via `onpeerconnection`. `404`, a network error, or a body with no servers leaves Galene's list unchanged. The API list does not include Galene's built-in TURN; that still arrives on `joined`.

Vite (`GALENE_PROXY_TARGET`, default `http://127.0.0.1:8443`) and nginx strip `/galene` and forward the browser `Host` header.

| Browser | Upstream |
| --- | --- |
| `/galene/ws` | Galene `/ws` |
| `/galene/group/<name>/.status` | Galene `/group/<name>/.status` |
| `/api/ice-servers` | this backend |

## Group file and join

The backend writes `groups/call-<code>.json` (`galeneGroup` on the room). The file is a wildcard user with permission `present`, `public: false`, and `max-clients` 8. `present` expands to `["present", "message"]` in `joined`. There is no per-user password and no Galene token. Both people publish because the wildcard user applies to every username.

`protocol.js` is `join(group, username, credentials)`. This client sends a unique username (`u` plus up to 16 alphanumeric characters of the device id) and `credentials: ''`. A future stateful token would be `{ type: 'token', token: '<token>' }` and would need `present`. Nothing in the current API issues one.

`GALENE_GROUPS_DIR` must be the directory Galene's `-groups` flag reads (`/app/groups` in Compose, bind-mounted from `./galene-groups`).

## `GET /api/ice-servers`

`200` JSON array of `RTCIceServer`. The client also accepts `{ "iceServers": [ ... ] }`.

With no `TURN_URLS`, the array is STUN only. The default STUN URL is `stun:stun.l.google.com:19302` (`STUN_URLS` replaces it, comma-separated).

With `TURN_URLS` (comma-separated):

| Variable | Role |
| --- | --- |
| `TURN_SECRET` | coturn `use-auth-secret`. Username is `<unix expiry>:<user id>`, or `<expiry>:galene` when the request has no device. Credential is base64(HMAC-SHA1(secret, username)) |
| `TURN_CREDENTIAL_TTL` | Seconds, default 3600, allowed 60–86400 |
| `TURN_USERNAME` / `TURN_PASSWORD` | Static password when `TURN_SECRET` is unset |

Coturn must use the same secret. The browser receives a normal password.

## Galene process

The entrypoint rewrites `data/config.json` on every start:

1. `GALENE_PROXY_URL` if set (full URL, including `/galene/`).
2. Else `PUBLIC_ORIGIN` with `/galene/` appended (`PUBLIC_ORIGIN` has no path, for example `https://calls.example.com`).
3. Else `http://localhost/galene/`.

`GALENE_TURN_ADDRESS` is passed to `-turn`. Default `auto` (listen on TCP and UDP 1194). Set it empty to disable TURN. In Docker the container usually has no public IPv4, so set `GALENE_TURN_ADDRESS` to `PUBLIC_IP:1194` and do not remap 1194 to another host port. The API does not advertise this built-in server; clients learn it from `joined.rtcConfiguration`.

`-udp-range` defaults to `8443` (`GALENE_UDP_RANGE` overrides). Compose publishes that as `8443/udp` so RTP is not stuck on unpublished ephemeral ports. Same-machine calls use this mux. Forward UDP 8443 on the firewall.

| Port | Proto | Why |
| --- | --- | --- |
| 80, 443 | TCP | Caddy: the app and the WebSocket |
| 8443 | TCP | Galene HTTP (`galene:8443` from nginx) |
| 8443 | UDP | RTP mux (`-udp-range 8443`) |
| 1194 | TCP and UDP | Built-in TURN. Relay allocations also use ephemeral UDP ports on the host when the address is public |

Galene's built-in TURN ignores 10/8, 172.16/12, and 192.168/16. On a bridge network, `-turn auto` often never starts. `GALENE_TURN_ADDRESS=PUBLIC_IP:1194` advertises the public address, but TURN relay sockets are extra UDP ports inside the container. Publishing 1194 does not publish those. For the built-in server across NAT, run Galene with host networking (nginx then uses `127.0.0.1:8443`, not the `galene` DNS name) and open UDP 8443, TCP/UDP 1194, and the ephemeral UDP range. An external coturn via `TURN_URLS` and `TURN_SECRET` keeps the relay outside the Galene container.

`galene/ice-servers.json.example` is Galene's own `data/ice-servers.json` shape. If that file exists, `-turn auto` does not start the built-in server. This deployment uses the entrypoint and `GET /api/ice-servers` instead of that file.
