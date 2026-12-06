package main

import (
	"net/http"
	"time"

	"github.com/gorilla/mux"
)

type devicePresence struct {
	DeviceID string  `json:"device_id"`
	UserID   string  `json:"user_id"`
	Name     string  `json:"name"`
	Status   string  `json:"status"`
	LastSeen *string `json:"last_seen"`
	CallID   string  `json:"call_id,omitempty"`
}

func (a *App) heartbeat(w http.ResponseWriter, r *http.Request) {
	dev := a.requireDevice(w, r)
	if dev == nil {
		return
	}
	if mux.Vars(r)["id"] != dev.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	now := formatTime(a.now())
	if _, err := a.db.Exec(`UPDATE devices SET last_seen = ? WHERE id = ?`, now, dev.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"device_id": dev.ID,
		"last_seen": now,
	})
}

func (a *App) listRoomDevices(w http.ResponseWriter, r *http.Request) {
	dev := a.requireDevice(w, r)
	if dev == nil {
		return
	}
	rm, err := a.roomByRef(mux.Vars(r)["id"])
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if rm == nil {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	ok, err := a.isMember(rm.ID, dev.UserID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if !ok {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	items, err := a.roomDevicePresence(rm.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func (a *App) roomDevicePresence(roomID string) ([]devicePresence, error) {
	rows, err := a.db.Query(`
		SELECT d.id, d.user_id, COALESCE(d.name, ''), d.last_seen
		FROM devices d
		WHERE d.user_id IN (SELECT user_id FROM room_members WHERE room_id = ?)
		ORDER BY d.user_id, d.id`, roomID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type row struct {
		id, userID, name string
		seen             sqlNull
	}
	var raw []row
	for rows.Next() {
		var item row
		if err := rows.Scan(&item.id, &item.userID, &item.name, &item.seen); err != nil {
			return nil, err
		}
		raw = append(raw, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	calls, err := a.activeCallsByRoom([]string{roomID})
	if err != nil {
		return nil, err
	}
	inCall := inCallMap(calls[roomID])
	now := a.now()
	items := make([]devicePresence, 0, len(raw))
	for _, item := range raw {
		var seen *timeValue
		if item.seen.valid && item.seen.s != "" {
			seen = &timeValue{t: normalizeTimeString(item.seen.s)}
		}
		status, callID := presenceStatus(item.userID, seen, now, inCall)
		out := devicePresence{
			DeviceID: item.id,
			UserID:   item.userID,
			Name:     item.name,
			Status:   status,
			LastSeen: formatPtr(seen),
		}
		if status == presenceInCall {
			out.CallID = callID
		}
		items = append(items, out)
	}
	return items, nil
}

func (a *App) activeCallsByRoom(roomIDs []string) (map[string][]callSession, error) {
	out := map[string][]callSession{}
	if len(roomIDs) == 0 {
		return out, nil
	}
	q := `SELECT ` + callColumns + ` FROM call_sessions WHERE state IN (?, ?) AND room_id IN (` + placeholders(len(roomIDs)) + `)`
	args := make([]any, 0, 2+len(roomIDs))
	args = append(args, stateRinging, stateAccepted)
	for _, id := range roomIDs {
		args = append(args, id)
	}
	rows, err := a.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		sess, err := scanCall(rows)
		if err != nil {
			return nil, err
		}
		out[sess.RoomID] = append(out[sess.RoomID], sess)
	}
	return out, rows.Err()
}

func inCallMap(sessions []callSession) map[string]string {
	m := map[string]string{}
	for _, s := range sessions {
		switch s.State {
		case stateAccepted:
			m[s.CallerID] = s.ID
			if s.CalleeID != nil && *s.CalleeID != "" {
				m[*s.CalleeID] = s.ID
			}
		case stateRinging:
			m[s.CallerID] = s.ID
		}
	}
	return m
}

func presenceStatus(userID string, lastSeen *timeValue, now time.Time, inCall map[string]string) (string, string) {
	if id, ok := inCall[userID]; ok && id != "" {
		return presenceInCall, id
	}
	if lastSeen != nil {
		if t, err := parseTime(lastSeen.t); err == nil && now.Sub(t) <= presenceOfflineTTL {
			return presenceOnline, ""
		}
	}
	return presenceOffline, ""
}

func formatPtr(v *timeValue) *string {
	if v == nil || v.t == "" {
		return nil
	}
	s := v.t
	return &s
}
