# Phase 1 Implementation

## Quick Start (Development)

### 1. Backend
```bash
cd backend
go mod tidy
go run main.go
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```

### 3. Galene
Run Galene separately (see https://galene.org) and configure groups matching room codes (`call-<code>`), or use the provided `docker-compose.yml`.

## Environment
- Frontend: `VITE_GALENE_URL` (default `https://localhost:8443`)
- Backend: `VAPID_PUBLIC`, `VAPID_PRIVATE` (auto-generated if unset)

## Notes
- Web Push requires HTTPS in production.
- Galene groups must exist or be auto-created for media to connect.
- Full protocol.js integration is prepared in `Room.tsx` (`connectToGalene`).
