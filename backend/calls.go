package main

import (
	"database/sql"
	"errors"
	"log"
	"net/http"

	"github.com/gorilla/mux"
)

func transitionAllowed(sess callSession, to string, act *actor) bool {
	switch to {
	case stateAccepted:
		if sess.State != stateRinging || act == nil || act.userID == "" || act.userID == sess.CallerID {
			return false
		}
	case stateRejected:
		if sess.State != stateRinging || act == nil || act.userID == "" || act.userID == sess.CallerID {
			return false
		}
	case stateCancelled:
		switch sess.State {
		case stateRinging:
			if act == nil || act.userID != sess.CallerID {
				return false
			}
		case stateAccepted:
			if act == nil || act.userID == "" {
				return false
			}
		default:
			return false
		}
	case stateMissed:
		if sess.State != stateRinging || act != nil {
			return false
		}
	case stateFailed:
		if act == nil || act.userID == "" {
			return false
		}
		if sess.State != stateRinging && sess.State != stateAccepted {
			return false
		}
	default:
		return false
	}
	return true
}

func (a *App) transitionCall(id, to string, act *actor) (callSession, int, bool, error) {
	tx, err := a.db.Begin()
	if err != nil {
		return callSession{}, 0, false, err
	}
	defer tx.Rollback()

	sess, err := getCallTx(tx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return callSession{}, http.StatusNotFound, false, nil
	}
	if err != nil {
		return callSession{}, 0, false, err
	}
	if sess.State == to {
		if err := tx.Commit(); err != nil {
			return callSession{}, 0, false, err
		}
		return sess, http.StatusOK, false, nil
	}
	if !transitionAllowed(sess, to, act) {
		if err := tx.Commit(); err != nil {
			return callSession{}, 0, false, err
		}
		return sess, http.StatusConflict, false, nil
	}

	now := formatTime(a.now())
	var res sql.Result
	if (to == stateAccepted || to == stateRejected) && act != nil {
		res, err = tx.Exec(`UPDATE call_sessions SET state = ?, callee_id = ?, updated_at = ? WHERE id = ? AND state = ?`,
			to, act.userID, now, id, sess.State)
		uid := act.userID
		sess.CalleeID = &uid
	} else {
		res, err = tx.Exec(`UPDATE call_sessions SET state = ?, updated_at = ? WHERE id = ? AND state = ?`,
			to, now, id, sess.State)
	}
	if err != nil {
		return callSession{}, 0, false, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		cur, err := getCallTx(tx, id)
		if err != nil {
			return callSession{}, 0, false, err
		}
		if err := tx.Commit(); err != nil {
			return callSession{}, 0, false, err
		}
		if cur.State == to {
			return cur, http.StatusOK, false, nil
		}
		return cur, http.StatusConflict, false, nil
	}
	if err := tx.Commit(); err != nil {
		return callSession{}, 0, false, err
	}
	sess.State = to
	sess.UpdatedAt = now
	return sess, http.StatusOK, true, nil
}

func (a *App) startCall(w http.ResponseWriter, r *http.Request) {
	dev := a.requireDevice(w, r)
	if dev == nil {
		return
	}
	var req struct {
		RoomID  string `json:"room_id"`
		RoomID2 string `json:"roomId"`
	}
	if !readJSON(w, r, &req, false) {
		return
	}
	ref := firstNonEmpty(req.RoomID, req.RoomID2)
	if ref == "" {
		writeError(w, http.StatusBadRequest, "bad request")
		return
	}
	rm, err := a.roomByRef(ref)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if rm == nil {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	if err := a.ensureMember(rm.ID, dev.UserID, dev.ID, false); err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if existing, err := a.activeCall(rm.ID); err == nil {
		if existing.CallerID == dev.UserID && existing.State == stateRinging {
			writeJSON(w, http.StatusOK, existing.public())
			return
		}
		writeJSON(w, http.StatusConflict, map[string]any{
			"error":   "call in progress",
			"call_id": existing.ID,
			"state":   existing.State,
		})
		return
	} else if !errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}

	id, err := randomHex(16)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	now := formatTime(a.now())
	_, err = a.db.Exec(`INSERT INTO call_sessions
		(id, room_id, caller_id, callee_id, caller_device_id, state, created_at, updated_at)
		VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`,
		id, rm.ID, dev.UserID, dev.ID, stateRinging, now, now)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	sess := callSession{
		ID: id, RoomID: rm.ID, CallerID: dev.UserID, CallerDeviceID: dev.ID,
		State: stateRinging, CreatedAt: now, UpdatedAt: now,
	}
	a.touchDevice(dev.ID)
	a.bumpActivity(rm.ID)
	a.sendCallPush(sess, pushIncoming, dev.UserID)
	writeJSON(w, http.StatusCreated, sess.public())
}

func (a *App) acceptCall(w http.ResponseWriter, r *http.Request) {
	a.postCallAction(w, r, stateAccepted)
}

func (a *App) rejectCall(w http.ResponseWriter, r *http.Request) {
	a.postCallAction(w, r, stateRejected)
}

func (a *App) cancelCall(w http.ResponseWriter, r *http.Request) {
	a.postCallAction(w, r, stateCancelled)
}

func (a *App) failCall(w http.ResponseWriter, r *http.Request) {
	a.postCallAction(w, r, stateFailed)
}

func (a *App) postCallAction(w http.ResponseWriter, r *http.Request, to string) {
	dev := a.requireDevice(w, r)
	if dev == nil {
		return
	}
	id := mux.Vars(r)["id"]
	current, err := a.getCall(id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	ok, err := a.isMember(current.RoomID, dev.UserID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if !ok {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	updated, status, changed, err := a.transitionCall(id, to, &actor{userID: dev.UserID, deviceID: dev.ID})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if status == http.StatusNotFound {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	if status == http.StatusConflict {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": "invalid transition",
			"state": updated.State,
		})
		return
	}
	if changed {
		a.touchDevice(dev.ID)
		a.bumpActivity(updated.RoomID)
		if to == stateCancelled {
			a.sendCallPush(updated, pushCancel, dev.UserID)
		}
	}
	writeJSON(w, http.StatusOK, updated.public())
}

func (a *App) getCallStatus(w http.ResponseWriter, r *http.Request) {
	id := mux.Vars(r)["id"]
	sess, err := a.getCall(id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	writeJSON(w, http.StatusOK, sess.public())
}

func (a *App) getIncoming(w http.ResponseWriter, r *http.Request) {
	ref := mux.Vars(r)["id"]
	rm, err := a.roomByRef(ref)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if rm == nil {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	sess, err := a.activeCall(rm.ID)
	if errors.Is(err, sql.ErrNoRows) {
		writeJSON(w, http.StatusOK, map[string]any{})
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if sess.State != stateRinging {
		writeJSON(w, http.StatusOK, map[string]any{})
		return
	}
	if dev, _ := a.deviceFromRequest(r); dev != nil && dev.UserID == sess.CallerID {
		writeJSON(w, http.StatusOK, map[string]any{})
		return
	}
	body := sess.public()
	body["call_id"] = sess.ID
	writeJSON(w, http.StatusOK, body)
}

func (a *App) sweepMissed() error {
	rows, err := a.db.Query(`SELECT id, created_at FROM call_sessions WHERE state = ?`, stateRinging)
	if err != nil {
		return err
	}
	type due struct{ id, created string }
	var items []due
	for rows.Next() {
		var d due
		if err := rows.Scan(&d.id, &d.created); err != nil {
			rows.Close()
			return err
		}
		items = append(items, d)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	deadline := a.now().Add(-ringTimeout)
	for _, item := range items {
		created, err := parseTime(item.created)
		if err != nil {
			continue
		}
		if created.After(deadline) {
			continue
		}
		updated, status, changed, err := a.transitionCall(item.id, stateMissed, nil)
		if err != nil {
			log.Printf("missed %s: %v", item.id, err)
			continue
		}
		if status == http.StatusOK && changed {
			a.bumpActivity(updated.RoomID)
			a.sendCallPush(updated, pushMissed, updated.CallerID)
		}
	}
	return nil
}
