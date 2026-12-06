package main

import "database/sql"

const (
	stateRinging   = "ringing"
	stateAccepted  = "accepted"
	stateRejected  = "rejected"
	stateMissed    = "missed"
	stateCancelled = "cancelled"
	stateFailed    = "failed"

	presenceOnline  = "online"
	presenceInCall  = "in_call"
	presenceOffline = "offline"

	roleCreator = "creator"
	roleJoined  = "joined"
)

type device struct {
	ID               string
	UserID           string
	Name             string
	PushSubscription sql.NullString
	TokenHash        string
	LastSeen         sql.NullString
	CreatedAt        string
}

type room struct {
	ID          string
	Code        string
	Name        sql.NullString
	GaleneGroup string
	CreatedAt   string
}

type callSession struct {
	ID             string
	RoomID         string
	CallerID       string
	CalleeID       *string
	CallerDeviceID string
	State          string
	CreatedAt      string
	UpdatedAt      string
}

type actor struct {
	userID   string
	deviceID string
}

func (s callSession) public() map[string]any {
	var callee any
	if s.CalleeID != nil && *s.CalleeID != "" {
		callee = *s.CalleeID
	}
	return map[string]any{
		"id":         s.ID,
		"room_id":    s.RoomID,
		"caller_id":  s.CallerID,
		"callee_id":  callee,
		"state":      s.State,
		"created_at": s.CreatedAt,
		"updated_at": s.UpdatedAt,
		// Compatibility with the Phase 1 client, which polls status and callId.
		"callId": s.ID,
		"status": s.State,
	}
}

type roomView struct {
	ID               string  `json:"id"`
	Code             string  `json:"code"`
	Name             *string `json:"name"`
	CreatorName      *string `json:"creator_name"`
	URL              string  `json:"url"`
	Link             string  `json:"link"`
	GaleneGroup      string  `json:"galene_group"`
	GaleneGroupCamel string  `json:"galeneGroup"`
	CreatedAt        string  `json:"created_at"`
}

func (rm room) view() roomView {
	return roomView{
		ID:               rm.ID,
		Code:             rm.Code,
		Name:             nullStringPtr(rm.Name),
		URL:              "/c/" + rm.Code,
		Link:             "/c/" + rm.Code,
		GaleneGroup:      rm.GaleneGroup,
		GaleneGroupCamel: rm.GaleneGroup,
		CreatedAt:        normalizeTimeString(rm.CreatedAt),
	}
}

func nullStringPtr(ns sql.NullString) *string {
	if !ns.Valid || ns.String == "" {
		return nil
	}
	s := ns.String
	return &s
}
