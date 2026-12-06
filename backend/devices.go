package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/gorilla/mux"
)

func (a *App) registerDevice(w http.ResponseWriter, r *http.Request) {
	var req struct {
		DeviceID     string           `json:"device_id"`
		DeviceID2    string           `json:"deviceId"`
		UserID       string           `json:"user_id"`
		UserID2      string           `json:"userId"`
		RoomID       string           `json:"room_id"`
		RoomID2      string           `json:"roomId"`
		Name         string           `json:"name"`
		Subscription *json.RawMessage `json:"subscription"`
	}
	if !readJSON(w, r, &req, false) {
		return
	}

	auth, err := a.deviceFromRequest(r)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}

	devID := firstNonEmpty(req.DeviceID, req.DeviceID2)
	if devID == "" && auth != nil {
		devID = auth.ID
	}
	if devID != "" && !validID(devID) {
		writeError(w, http.StatusBadRequest, "bad request")
		return
	}
	userID := firstNonEmpty(req.UserID, req.UserID2)
	if auth != nil {
		userID = auth.UserID
	}
	if userID != "" && !validID(userID) {
		writeError(w, http.StatusBadRequest, "bad request")
		return
	}

	roomRef := firstNonEmpty(req.RoomID, req.RoomID2)
	var rm *room
	if roomRef != "" {
		rm, err = a.roomByRef(roomRef)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "internal error")
			return
		}
		if rm == nil {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
	}

	subSet := req.Subscription != nil
	var subValue any
	if subSet {
		if string(*req.Subscription) == "null" {
			subValue = nil
		} else {
			raw, msg := normalizeSubscription(*req.Subscription)
			if msg != "" {
				writeError(w, http.StatusBadRequest, msg)
				return
			}
			subValue = raw
		}
	}

	name := truncateRunes(strings.TrimSpace(req.Name), maxRoomNameLen)
	var nameValue any
	if name != "" {
		nameValue = name
	}
	now := formatTime(a.now())

	var token string
	if devID != "" {
		existing, err := a.getDevice(devID)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusInternalServerError, "internal error")
			return
		}
		if existing != nil {
			if existing.TokenHash != "" && (auth == nil || auth.ID != existing.ID) {
				writeError(w, http.StatusUnauthorized, "unauthorized")
				return
			}
			if existing.TokenHash == "" {
				raw, hash, err := newToken()
				if err != nil {
					writeError(w, http.StatusInternalServerError, "internal error")
					return
				}
				token = raw
				if _, err := a.db.Exec(`UPDATE devices SET token_hash = ? WHERE id = ?`, hash, existing.ID); err != nil {
					writeError(w, http.StatusInternalServerError, "internal error")
					return
				}
			}
			if subSet {
				_, err = a.db.Exec(`UPDATE devices SET name = ?, push_subscription = ?, last_seen = ? WHERE id = ?`,
					nameValue, subValue, now, existing.ID)
			} else {
				_, err = a.db.Exec(`UPDATE devices SET name = ?, last_seen = ? WHERE id = ?`,
					nameValue, now, existing.ID)
			}
			if err != nil {
				writeError(w, http.StatusInternalServerError, "internal error")
				return
			}
			if rm != nil {
				if err := a.ensureMember(rm.ID, existing.UserID, existing.ID, false); err != nil {
					writeError(w, http.StatusInternalServerError, "internal error")
					return
				}
			}
			a.writeDevice(w, r, existing.ID, existing.UserID, token)
			return
		}
	}

	if devID == "" {
		devID, err = randomHex(16)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "internal error")
			return
		}
	}
	if userID == "" {
		userID, err = randomHex(16)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "internal error")
			return
		}
	}
	raw, hash, err := newToken()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	token = raw
	_, err = a.db.Exec(`INSERT INTO devices
		(id, user_id, name, push_subscription, token_hash, last_seen, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		devID, userID, nameValue, subValue, hash, now, now)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if rm != nil {
		if err := a.ensureMember(rm.ID, userID, devID, false); err != nil {
			writeError(w, http.StatusInternalServerError, "internal error")
			return
		}
	}
	a.writeDevice(w, r, devID, userID, token)
}

func (a *App) writeDevice(w http.ResponseWriter, r *http.Request, id, userID, token string) {
	if token != "" {
		a.setTokenCookie(w, r, token)
	}
	body := map[string]any{
		"device_id": id,
		"deviceId":  id,
		"user_id":   userID,
	}
	if token != "" {
		body["token"] = token
	}
	writeJSON(w, http.StatusOK, body)
}

func (a *App) unregisterPush(w http.ResponseWriter, r *http.Request) {
	dev := a.requireDevice(w, r)
	if dev == nil {
		return
	}
	if mux.Vars(r)["id"] != dev.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if _, err := a.db.Exec(`UPDATE devices SET push_subscription = NULL WHERE id = ?`, dev.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func normalizeSubscription(raw json.RawMessage) (string, string) {
	var sub struct {
		Endpoint string `json:"endpoint"`
	}
	if err := json.Unmarshal(raw, &sub); err != nil || strings.TrimSpace(sub.Endpoint) == "" {
		return "", "bad request"
	}
	return string(raw), ""
}

func validID(s string) bool {
	if len(s) < 8 || len(s) > 64 {
		return false
	}
	for _, r := range s {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '_', r == '-':
		default:
			return false
		}
	}
	return true
}

func truncateRunes(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	r := []rune(s)
	return string(r[:n])
}
