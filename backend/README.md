# Backend

Small Go + SQLite service for call coordination and Web Push.

## Run
```bash
go mod tidy
go run main.go
```

## Environment
- `VAPID_PUBLIC` / `VAPID_PRIVATE` — required for production (auto-generated if unset)
- `PORT` — listen port (default 8080)
- `DATA_DIR` — SQLite directory (default `/app/data`)
- `GALENE_GROUPS_DIR` — where room creation writes `call-<code>.json` (default `/galene-groups`). Must be the directory Galene reads.
- `TURN_URLS` — comma-separated STUN/TURN URLs for `GET /api/ice-servers`. Unset returns `[]` and the browser keeps Galene's ICE list.
- `TURN_SECRET` — coturn `use-auth-secret`. Mints a 24-hour username and HMAC-SHA1 password.
- `TURN_USERNAME` / `TURN_CREDENTIAL` — static TURN password when `TURN_SECRET` is unset.

## Endpoints
- `GET /api/vapid-public`
- `GET /api/ice-servers` — `RTCIceServer[]` (`urls`, optional `username` and `credential`). `[]` when TURN is not configured. See `docs/media.md`.
- `POST /api/rooms`
- `GET /api/rooms/{code}`
- `GET /api/rooms/{code}/presence?deviceId=` — other devices in the room
- `GET /api/rooms/{id}/incoming` — ringing call, including `callerDeviceId` and `callerName`
- `POST /api/devices`
- `POST /api/presence` — `{ deviceId, roomId, state, name }`. `state` is `online`, `incall`, or `offline`. A device is only `online` or `incall` when `last_seen` is within 20 seconds.
- `POST /api/calls` — body may include `callerName`
- `POST /api/calls/{id}/accept|reject|cancel|end`
- `GET /api/calls/{id}`

`end` moves an `accepted` call to `ended`. Ending a call that is still `ringing` leaves it ringing; cancel is the hangup used before answer.

Incoming push payloads are `{ type, callId, roomId, url, callerName }` with `url` set to `/c/<code>`.
