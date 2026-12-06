package main

import (
	"database/sql"
	"errors"
)

func (a *App) getDevice(id string) (*device, error) {
	row := a.db.QueryRow(`SELECT id, user_id, COALESCE(name, ''), push_subscription, COALESCE(token_hash, ''), last_seen, created_at FROM devices WHERE id = ?`, id)
	return scanDevice(row)
}

func (a *App) getDeviceByHash(hash string) (*device, error) {
	row := a.db.QueryRow(`SELECT id, user_id, COALESCE(name, ''), push_subscription, COALESCE(token_hash, ''), last_seen, created_at FROM devices WHERE token_hash = ?`, hash)
	return scanDevice(row)
}

func scanDevice(row *sql.Row) (*device, error) {
	var d device
	if err := row.Scan(&d.ID, &d.UserID, &d.Name, &d.PushSubscription, &d.TokenHash, &d.LastSeen, &d.CreatedAt); err != nil {
		return nil, err
	}
	d.CreatedAt = normalizeTimeString(d.CreatedAt)
	if d.LastSeen.Valid {
		d.LastSeen.String = normalizeTimeString(d.LastSeen.String)
	}
	return &d, nil
}

func (a *App) roomByRef(ref string) (*room, error) {
	row := a.db.QueryRow(`SELECT id, code, name, galene_group, created_at FROM rooms WHERE id = ? OR code = ?`, ref, ref)
	var rm room
	if err := row.Scan(&rm.ID, &rm.Code, &rm.Name, &rm.GaleneGroup, &rm.CreatedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	rm.CreatedAt = normalizeTimeString(rm.CreatedAt)
	return &rm, nil
}

const callColumns = `id, room_id, caller_id, callee_id, caller_device_id, state, created_at, updated_at`

func (a *App) getCall(id string) (callSession, error) {
	return scanCall(a.db.QueryRow(`SELECT `+callColumns+` FROM call_sessions WHERE id = ?`, id))
}

func getCallTx(tx *sql.Tx, id string) (callSession, error) {
	return scanCall(tx.QueryRow(`SELECT `+callColumns+` FROM call_sessions WHERE id = ?`, id))
}

type scanner interface {
	Scan(dest ...any) error
}

func scanCall(row scanner) (callSession, error) {
	var s callSession
	var callee, dev sql.NullString
	if err := row.Scan(&s.ID, &s.RoomID, &s.CallerID, &callee, &dev, &s.State, &s.CreatedAt, &s.UpdatedAt); err != nil {
		return callSession{}, err
	}
	if callee.Valid && callee.String != "" {
		c := callee.String
		s.CalleeID = &c
	}
	if dev.Valid {
		s.CallerDeviceID = dev.String
	}
	s.CreatedAt = normalizeTimeString(s.CreatedAt)
	s.UpdatedAt = normalizeTimeString(s.UpdatedAt)
	return s, nil
}

func (a *App) activeCall(roomID string) (callSession, error) {
	return scanCall(a.db.QueryRow(`SELECT `+callColumns+` FROM call_sessions WHERE room_id = ? AND state IN (?, ?) ORDER BY created_at DESC LIMIT 1`,
		roomID, stateRinging, stateAccepted))
}
