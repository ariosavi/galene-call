package main

import (
	"log"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/gorilla/mux"
)

func normalizeRoomName(raw string) (string, string) {
	name := strings.TrimSpace(raw)
	if utf8.RuneCountInString(name) > maxRoomNameLen {
		return "", "name too long"
	}
	for _, r := range name {
		if r < 0x20 || r == 0x7f {
			return "", "invalid name"
		}
	}
	return name, ""
}

func (a *App) createRoom(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name *string `json:"name"`
	}
	if !readJSON(w, r, &req, true) {
		return
	}
	var name any
	if req.Name != nil {
		n, msg := normalizeRoomName(*req.Name)
		if msg != "" {
			writeError(w, http.StatusBadRequest, msg)
			return
		}
		if n != "" {
			name = n
		}
	}

	code, err := randomHex(8)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	group := "call-" + code
	now := formatTime(a.now())
	if _, err := a.db.Exec(`INSERT INTO rooms (id, code, galene_group, name, created_at) VALUES (?, ?, ?, ?, ?)`,
		code, code, group, name, now); err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if err := a.writeGaleneGroup(group); err != nil {
		a.deleteRoom(code)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if dev, _ := a.deviceFromRequest(r); dev != nil {
		if err := a.ensureMember(code, dev.UserID, dev.ID, true); err != nil {
			a.deleteRoom(code)
			_ = a.removeGroupFile(group)
			writeError(w, http.StatusInternalServerError, "internal error")
			return
		}
	}
	rm, err := a.roomByRef(code)
	if err != nil || rm == nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	writeJSON(w, http.StatusCreated, a.presentRoom(*rm))
}

func (a *App) deleteRoom(id string) {
	_, _ = a.db.Exec(`DELETE FROM room_members WHERE room_id = ?`, id)
	_, _ = a.db.Exec(`DELETE FROM call_sessions WHERE room_id = ?`, id)
	_, _ = a.db.Exec(`DELETE FROM rooms WHERE id = ?`, id)
}

func (a *App) getRoom(w http.ResponseWriter, r *http.Request) {
	rm, err := a.roomByRef(mux.Vars(r)["id"])
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if rm == nil {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	if dev, err := a.deviceFromRequest(r); err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	} else if dev != nil {
		if err := a.ensureMember(rm.ID, dev.UserID, dev.ID, false); err != nil {
			writeError(w, http.StatusInternalServerError, "internal error")
			return
		}
	}
	writeJSON(w, http.StatusOK, a.presentRoom(*rm))
}

func (a *App) patchRoom(w http.ResponseWriter, r *http.Request) {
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
	var req struct {
		Name *string `json:"name"`
	}
	if !readJSON(w, r, &req, false) {
		return
	}
	if req.Name == nil {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	n, msg := normalizeRoomName(*req.Name)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	var name any
	if n != "" {
		name = n
	}
	if _, err := a.db.Exec(`UPDATE rooms SET name = ? WHERE id = ?`, name, rm.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	updated, err := a.roomByRef(rm.ID)
	if err != nil || updated == nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	writeJSON(w, http.StatusOK, a.presentRoom(*updated))
}

type roomListItem struct {
	ID           string        `json:"id"`
	Name         *string       `json:"name"`
	CreatorName  *string       `json:"creator_name"`
	URL          string        `json:"url"`
	Role         string        `json:"role"`
	LastActivity string        `json:"last_activity"`
	Peer         *peerPresence `json:"peer"`
}

type peerPresence struct {
	UserID   string  `json:"user_id"`
	Name     string  `json:"name"`
	Status   string  `json:"status"`
	LastSeen *string `json:"last_seen"`
	CallID   string  `json:"call_id,omitempty"`
}

func (a *App) listMyRooms(w http.ResponseWriter, r *http.Request) {
	dev := a.requireDevice(w, r)
	if dev == nil {
		return
	}
	items, err := a.roomsForUser(dev.UserID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func (a *App) roomsForUser(userID string) ([]roomListItem, error) {
	rows, err := a.db.Query(`
		SELECT r.id, r.name, r.code, rm.role, rm.last_activity_at
		FROM room_members rm
		JOIN rooms r ON r.id = rm.room_id
		WHERE rm.user_id = ?
		ORDER BY rm.last_activity_at DESC, r.id ASC`, userID)
	if err != nil {
		return nil, err
	}
	var items []roomListItem
	var ids []string
	for rows.Next() {
		var item roomListItem
		var name sqlNull
		var activity string
		if err := rows.Scan(&item.ID, &name, &item.URL, &item.Role, &activity); err != nil {
			rows.Close()
			return nil, err
		}
		item.Name = name.ptr()
		item.URL = "/c/" + item.URL
		item.LastActivity = normalizeTimeString(activity)
		items = append(items, item)
		ids = append(ids, item.ID)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	if items == nil {
		items = []roomListItem{}
	}
	if len(ids) == 0 {
		return items, nil
	}

	peers, err := a.peerAggregates(userID, ids)
	if err != nil {
		return nil, err
	}
	calls, err := a.activeCallsByRoom(ids)
	if err != nil {
		return nil, err
	}
	now := a.now()
	for i := range items {
		agg := peers[items[i].ID]
		if len(agg) != 1 {
			continue
		}
		var p *peerAgg
		for _, v := range agg {
			p = v
		}
		inCall := inCallMap(calls[items[i].ID])
		status, callID := presenceStatus(p.userID, p.lastSeen, now, inCall)
		peer := &peerPresence{
			UserID:   p.userID,
			Name:     p.name,
			Status:   status,
			LastSeen: formatPtr(p.lastSeen),
		}
		if status == presenceInCall {
			peer.CallID = callID
		}
		items[i].Peer = peer
	}
	names, err := a.creatorNamesByRoom(ids)
	if err != nil {
		return nil, err
	}
	for i := range items {
		items[i].CreatorName = namePtr(names[items[i].ID])
	}
	return items, nil
}

func namePtr(s string) *string {
	if s == "" {
		return nil
	}
	v := s
	return &v
}

// presentRoom adds the creator's display name. `name` stays the optional
// room label; clients must not treat that label as the other person's name.
func (a *App) presentRoom(rm room) roomView {
	view := rm.view()
	names, err := a.creatorNamesByRoom([]string{rm.ID})
	if err != nil {
		log.Printf("creator name: %v", err)
		return view
	}
	view.CreatorName = namePtr(names[rm.ID])
	return view
}

// creatorNamesByRoom is the newest non-empty device name of each room's creator.
func (a *App) creatorNamesByRoom(roomIDs []string) (map[string]string, error) {
	out := map[string]string{}
	if len(roomIDs) == 0 {
		return out, nil
	}
	q := `
		SELECT rm.room_id, COALESCE(d.name, ''), COALESCE(d.last_seen, ''), COALESCE(d.created_at, '')
		FROM room_members rm
		JOIN devices d ON d.user_id = rm.user_id
		WHERE rm.role = ? AND rm.room_id IN (` + placeholders(len(roomIDs)) + `)`
	args := make([]any, 0, 1+len(roomIDs))
	args = append(args, roleCreator)
	for _, id := range roomIDs {
		args = append(args, id)
	}
	rows, err := a.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	bestAt := map[string]string{}
	for rows.Next() {
		var roomID, name, seen, created string
		if err := rows.Scan(&roomID, &name, &seen, &created); err != nil {
			return nil, err
		}
		name = strings.TrimSpace(name)
		if name == "" {
			continue
		}
		at := seen
		if at == "" {
			at = created
		}
		if prev, ok := bestAt[roomID]; ok && at <= prev {
			continue
		}
		bestAt[roomID] = at
		out[roomID] = name
	}
	return out, rows.Err()
}

type peerAgg struct {
	userID     string
	name       string
	bestNameAt string
	lastSeen   *timeValue
}

type timeValue struct {
	t string
}

func (a *App) peerAggregates(self string, roomIDs []string) (map[string]map[string]*peerAgg, error) {
	q := `
		SELECT rm.room_id, rm.user_id, COALESCE(d.name, ''), d.last_seen
		FROM room_members rm
		LEFT JOIN devices d ON d.user_id = rm.user_id
		WHERE rm.user_id != ? AND rm.room_id IN (` + placeholders(len(roomIDs)) + `)`
	args := make([]any, 0, 1+len(roomIDs))
	args = append(args, self)
	for _, id := range roomIDs {
		args = append(args, id)
	}
	rows, err := a.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]map[string]*peerAgg{}
	for rows.Next() {
		var roomID, userID, name string
		var seen sqlNull
		if err := rows.Scan(&roomID, &userID, &name, &seen); err != nil {
			return nil, err
		}
		if out[roomID] == nil {
			out[roomID] = map[string]*peerAgg{}
		}
		p := out[roomID][userID]
		if p == nil {
			p = &peerAgg{userID: userID}
			out[roomID][userID] = p
		}
		var seenStr string
		if seen.valid {
			seenStr = normalizeTimeString(seen.s)
		}
		if name != "" && (p.name == "" || seenStr > p.bestNameAt) {
			p.name = name
			p.bestNameAt = seenStr
		}
		if seenStr != "" && (p.lastSeen == nil || seenStr > p.lastSeen.t) {
			p.lastSeen = &timeValue{t: seenStr}
		}
	}
	return out, rows.Err()
}

func placeholders(n int) string {
	if n <= 0 {
		return ""
	}
	return strings.TrimRight(strings.Repeat("?,", n), ",")
}
