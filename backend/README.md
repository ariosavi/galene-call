# Backend

Small Go + SQLite service for call coordination, Web Push, and presence. Media stays on Galene.

## Run

```bash
go mod tidy
go test ./...
go run main.go
```

The HTTP contract for the frontend is [docs/api.md](../docs/api.md).

## Environment

- `PORT` — listen port (default `8080`)
- `DATA_DIR` — SQLite directory (default `/app/data` when that directory exists, otherwise `./data`)
- `GALENE_GROUPS_DIR` — where room group files are written (default `/galene-groups`, or `./galene-groups` if that path is not writable)
- `VAPID_PUBLIC` / `VAPID_PRIVATE` — Web Push keys. If unset, a keypair is generated and stored in `DATA_DIR/vapid.json`
- `VAPID_SUBSCRIBER` — VAPID `sub` claim (default `mailto:admin@galene-call.example`)
- `STUN_URLS` — comma-separated STUN URLs (default `stun:stun.l.google.com:19302`)
- `TURN_URLS` — comma-separated external TURN URLs. Unset means `/api/ice-servers` is STUN-only
- `TURN_SECRET` — coturn `use-auth-secret` shared secret; produces short-lived credentials
- `TURN_CREDENTIAL_TTL` — lifetime of those credentials in seconds (default `3600`, range 60–86400)
- `TURN_USERNAME` / `TURN_PASSWORD` — static TURN credentials, used only when `TURN_SECRET` is unset

Galene's own proxy URL and built-in TURN port are configured on the Galene container, not here. See the deployment section of [docs/api.md](../docs/api.md#galene-and-deployment).
