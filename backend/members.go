package main

import (
	"log"
	"strings"
)

func (a *App) isMember(roomID, userID string) (bool, error) {
	var n int
	err := a.db.QueryRow(`SELECT COUNT(*) FROM room_members WHERE room_id = ? AND user_id = ?`, roomID, userID).Scan(&n)
	if err != nil {
		return false, err
	}
	return n > 0, nil
}

// ensureMember records a creator or joined row. The first member of a room
// becomes creator unless asCreator forces it. Existing roles are kept.
func (a *App) ensureMember(roomID, userID, deviceID string, asCreator bool) error {
	dev := nullable(deviceID)
	res, err := a.db.Exec(`UPDATE room_members SET device_id = COALESCE(?, device_id) WHERE room_id = ? AND user_id = ?`,
		dev, roomID, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n > 0 {
		return nil
	}

	role := "joined"
	if asCreator {
		role = "creator"
	} else {
		var creators int
		if err := a.db.QueryRow(`SELECT COUNT(*) FROM room_members WHERE room_id = ? AND role = 'creator'`, roomID).Scan(&creators); err != nil {
			return err
		}
		if creators == 0 {
			role = "creator"
		}
	}
	now := formatTime(a.now())
	_, err = a.db.Exec(`INSERT INTO room_members
		(room_id, user_id, device_id, role, joined_at, last_activity_at)
		VALUES (?, ?, ?, ?, ?, ?)`, roomID, userID, dev, role, now, now)
	if err == nil {
		return nil
	}
	if !isUnique(err) {
		return err
	}
	res, err = a.db.Exec(`UPDATE room_members SET device_id = COALESCE(?, device_id) WHERE room_id = ? AND user_id = ?`,
		dev, roomID, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n > 0 {
		return nil
	}
	_, err = a.db.Exec(`INSERT INTO room_members
		(room_id, user_id, device_id, role, joined_at, last_activity_at)
		VALUES (?, ?, ?, 'joined', ?, ?)`, roomID, userID, dev, now, now)
	if err != nil && isUnique(err) {
		return nil
	}
	return err
}

func (a *App) bumpActivity(roomID string) {
	if _, err := a.db.Exec(`UPDATE room_members SET last_activity_at = ? WHERE room_id = ?`, formatTime(a.now()), roomID); err != nil {
		log.Printf("bump activity: %v", err)
	}
}

func (a *App) touchDevice(id string) {
	if id == "" {
		return
	}
	if _, err := a.db.Exec(`UPDATE devices SET last_seen = ? WHERE id = ?`, formatTime(a.now()), id); err != nil {
		log.Printf("touch device: %v", err)
	}
}

func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func isUnique(err error) bool {
	return err != nil && strings.Contains(err.Error(), "UNIQUE")
}
