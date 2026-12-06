package main

import (
	"encoding/json"
	"io"
	"log"
	"net/http"
	"time"

	"github.com/SherClockHolmes/webpush-go"
)

const (
	pushIncoming = "incoming_call"
	pushCancel   = "call_cancelled"
	pushMissed   = "call_missed"
	pushUrgency  = "high"
)

type pushOptions struct {
	TTL     int
	Urgency string
	Topic   string
}

type pushSender interface {
	Send(subJSON string, payload []byte, opt pushOptions) (status int, err error)
}

type webPushSender struct {
	app *App
}

func (s *webPushSender) Send(subJSON string, payload []byte, opt pushOptions) (int, error) {
	var sub webpush.Subscription
	if err := json.Unmarshal([]byte(subJSON), &sub); err != nil {
		return 0, err
	}
	resp, err := webpush.SendNotification(payload, &sub, &webpush.Options{
		Subscriber:      s.app.cfg.subscriber,
		VAPIDPublicKey:  s.app.vapidPublic,
		VAPIDPrivateKey: s.app.vapidPrivate,
		TTL:             opt.TTL,
		Urgency:         webpush.Urgency(opt.Urgency),
		Topic:           opt.Topic,
	})
	if resp != nil {
		defer resp.Body.Close()
		_, _ = io.Copy(io.Discard, resp.Body)
		return resp.StatusCode, err
	}
	return 0, err
}

type pushBody struct {
	Type      string    `json:"type"`
	CallID    string    `json:"call_id"`
	RoomID    string    `json:"room_id"`
	Caller    pushParty `json:"caller"`
	URL       string    `json:"url"`
	CreatedAt string    `json:"created_at"`
	ExpiresAt string    `json:"expires_at"`
}

type pushParty struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

func (a *App) buildPushPayload(kind string, sess callSession, callerName string) ([]byte, error) {
	created, err := parseTime(sess.CreatedAt)
	if err != nil {
		created = a.now()
	}
	body := pushBody{
		Type:      kind,
		CallID:    sess.ID,
		RoomID:    sess.RoomID,
		Caller:    pushParty{ID: sess.CallerID, Name: callerName},
		URL:       "/room/" + sess.RoomID + "?call=" + sess.ID,
		CreatedAt: formatTime(created),
		ExpiresAt: formatTime(created.Add(ringTimeout)),
	}
	return json.Marshal(body)
}

func (a *App) sendCallPush(sess callSession, kind, exceptUserID string) {
	if a.sender == nil {
		return
	}
	payload, err := a.buildPushPayload(kind, sess, a.userName(sess.CallerID))
	if err != nil {
		log.Printf("push payload: %v", err)
		return
	}
	rows, err := a.db.Query(`
		SELECT id, push_subscription FROM devices
		WHERE user_id IN (SELECT user_id FROM room_members WHERE room_id = ?)
		  AND user_id != ?
		  AND push_subscription IS NOT NULL
		  AND push_subscription != ''`, sess.RoomID, exceptUserID)
	if err != nil {
		log.Printf("push query: %v", err)
		return
	}
	defer rows.Close()
	opt := pushOptions{
		TTL:     int(ringTimeout / time.Second),
		Urgency: pushUrgency,
		Topic:   sess.ID,
	}
	for rows.Next() {
		var id, sub string
		if err := rows.Scan(&id, &sub); err != nil {
			continue
		}
		status, err := a.sender.Send(sub, payload, opt)
		if status == http.StatusNotFound || status == http.StatusGone {
			if _, e := a.db.Exec(`UPDATE devices SET push_subscription = NULL WHERE id = ?`, id); e != nil {
				log.Printf("clear subscription %s: %v", id, e)
			}
			continue
		}
		if err != nil {
			log.Printf("push %s: %v", id, err)
		}
	}
}

func (a *App) userName(userID string) string {
	var name string
	err := a.db.QueryRow(`
		SELECT name FROM devices
		WHERE user_id = ? AND name IS NOT NULL AND name != ''
		ORDER BY COALESCE(last_seen, created_at) DESC LIMIT 1`, userID).Scan(&name)
	if err != nil {
		return ""
	}
	return name
}
