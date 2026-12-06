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

## Endpoints
- `GET /api/vapid-public`
- `POST /api/rooms`
- `GET /api/rooms/{code}`
- `POST /api/devices`
- `POST /api/calls`
- `POST /api/calls/{id}/accept|reject|cancel`
- `GET /api/calls/{id}`
