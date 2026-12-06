package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

func newTestApp(t *testing.T) (*App, *recordingSender) {
	t.Helper()
	dir := t.TempDir()
	db, err := openDB(dir + "/test.db")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	cfg := config{
		dataDir:    dir,
		groupsDir:  dir + "/groups",
		subscriber: "mailto:test@example.com",
		ice: iceConfig{
			STUNURLs: []string{defaultSTUN},
			TURNTTL:  defaultTURNTTL,
		},
	}
	app := newApp(db, cfg)
	rec := &recordingSender{status: http.StatusCreated}
	app.sender = rec
	app.vapidPublic = "test-public"
	app.vapidPrivate = "test-private"
	return app, rec
}

type recordingSender struct {
	mu     sync.Mutex
	status int
	calls  []sentPush
}

type sentPush struct {
	Sub     string
	Payload []byte
	TTL     int
	Urgency string
	Topic   string
}

func (s *recordingSender) Send(sub string, payload []byte, opt pushOptions) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.calls = append(s.calls, sentPush{
		Sub:     sub,
		Payload: append([]byte(nil), payload...),
		TTL:     opt.TTL,
		Urgency: opt.Urgency,
		Topic:   opt.Topic,
	})
	status := s.status
	if status == 0 {
		status = http.StatusCreated
	}
	return status, nil
}

func (s *recordingSender) all() []sentPush {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]sentPush, len(s.calls))
	copy(out, s.calls)
	return out
}

func (s *recordingSender) reset() {
	s.mu.Lock()
	s.calls = nil
	s.mu.Unlock()
}

func (a *App) do(method, path, token string, body any) *httptest.ResponseRecorder {
	var rdr io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rdr = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, rdr)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rr := httptest.NewRecorder()
	a.Handler().ServeHTTP(rr, req)
	return rr
}

func decode(t *testing.T, rr *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(rr.Body.Bytes(), &m); err != nil {
		t.Fatalf("status %d body %s: %v", rr.Code, rr.Body.String(), err)
	}
	return m
}

func decodeList(t *testing.T, rr *httptest.ResponseRecorder) []map[string]any {
	t.Helper()
	var m []map[string]any
	if err := json.Unmarshal(rr.Body.Bytes(), &m); err != nil {
		t.Fatalf("status %d body %s: %v", rr.Code, rr.Body.String(), err)
	}
	return m
}

type reg struct {
	token  string
	device string
	user   string
}

func (a *App) register(t *testing.T, name, userID, roomID string) reg {
	t.Helper()
	body := map[string]any{"name": name}
	if userID != "" {
		body["user_id"] = userID
	}
	if roomID != "" {
		body["room_id"] = roomID
	}
	rr := a.do(http.MethodPost, "/api/devices", "", body)
	if rr.Code != http.StatusOK {
		t.Fatalf("register: %d %s", rr.Code, rr.Body.String())
	}
	m := decode(t, rr)
	return reg{
		token:  m["token"].(string),
		device: m["device_id"].(string),
		user:   m["user_id"].(string),
	}
}

func (a *App) createNamedRoom(t *testing.T, token, name string) roomView {
	t.Helper()
	body := map[string]any{}
	if name != "" {
		body["name"] = name
	}
	rr := a.do(http.MethodPost, "/api/rooms", token, body)
	if rr.Code != http.StatusCreated {
		t.Fatalf("create room: %d %s", rr.Code, rr.Body.String())
	}
	var view roomView
	if err := json.Unmarshal(rr.Body.Bytes(), &view); err != nil {
		t.Fatal(err)
	}
	return view
}

func fixedNow() time.Time {
	return time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
}

func jsonRaw(s string) json.RawMessage {
	return json.RawMessage(s)
}

func jsonUnmarshal(b []byte, v any) error {
	return json.Unmarshal(b, v)
}
