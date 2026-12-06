package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync"
	"testing"
)

func setupTestDB(t *testing.T) http.Handler {
	t.Helper()
	t.Setenv("GALENE_GROUPS_DIR", t.TempDir())
	var err error
	db, err = openDatabase(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if err := initDB(); err != nil {
		t.Fatal(err)
	}
	return newRouter()
}

func doJSON(t *testing.T, h http.Handler, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestCallPresenceAndEnd(t *testing.T) {
	h := setupTestDB(t)

	rec := doJSON(t, h, http.MethodPost, "/api/rooms", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("create room: %d %s", rec.Code, rec.Body.String())
	}
	var room struct {
		ID   string `json:"id"`
		Code string `json:"code"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &room); err != nil {
		t.Fatal(err)
	}

	rec = doJSON(t, h, http.MethodPost, "/api/devices", map[string]string{
		"roomId": room.ID, "name": "Ada",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("register ada: %d %s", rec.Code, rec.Body.String())
	}
	var ada struct {
		DeviceID string `json:"deviceId"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &ada); err != nil {
		t.Fatal(err)
	}

	rec = doJSON(t, h, http.MethodPost, "/api/devices", map[string]string{
		"roomId": room.ID, "name": "Grace",
	})
	var grace struct {
		DeviceID string `json:"deviceId"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &grace); err != nil {
		t.Fatal(err)
	}

	rec = doJSON(t, h, http.MethodGet, "/api/rooms/"+room.Code+"/presence?deviceId="+ada.DeviceID, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("presence: %d %s", rec.Code, rec.Body.String())
	}
	var presence struct {
		Peers []struct {
			DeviceID string `json:"deviceId"`
			Name     string `json:"name"`
			Status   string `json:"status"`
		} `json:"peers"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &presence); err != nil {
		t.Fatal(err)
	}
	if len(presence.Peers) != 1 || presence.Peers[0].DeviceID != grace.DeviceID || presence.Peers[0].Status != "online" {
		t.Fatalf("expected Grace online, got %#v", presence.Peers)
	}

	rec = doJSON(t, h, http.MethodPost, "/api/presence", map[string]string{
		"deviceId": grace.DeviceID, "roomId": room.ID, "state": "incall", "name": "Grace Hopper",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("set presence: %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSON(t, h, http.MethodGet, "/api/rooms/"+room.Code+"/presence?deviceId="+ada.DeviceID, nil)
	if err := json.Unmarshal(rec.Body.Bytes(), &presence); err != nil {
		t.Fatal(err)
	}
	if presence.Peers[0].Status != "incall" || presence.Peers[0].Name != "Grace Hopper" {
		t.Fatalf("expected in-call Grace Hopper, got %#v", presence.Peers[0])
	}

	if _, err := db.Exec(`UPDATE devices SET last_seen = datetime('now', '-2 minutes') WHERE id = ?`, grace.DeviceID); err != nil {
		t.Fatal(err)
	}
	rec = doJSON(t, h, http.MethodGet, "/api/rooms/"+room.Code+"/presence?deviceId="+ada.DeviceID, nil)
	if err := json.Unmarshal(rec.Body.Bytes(), &presence); err != nil {
		t.Fatal(err)
	}
	if presence.Peers[0].Status != "offline" {
		t.Fatalf("stale heartbeat should be offline, got %s", presence.Peers[0].Status)
	}

	rec = doJSON(t, h, http.MethodPost, "/api/calls", map[string]string{
		"roomId": room.ID, "callerDeviceId": ada.DeviceID, "callerName": "Ada",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("start call: %d %s", rec.Code, rec.Body.String())
	}
	var call struct {
		CallID string `json:"callId"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &call); err != nil {
		t.Fatal(err)
	}

	rec = doJSON(t, h, http.MethodGet, "/api/rooms/"+room.ID+"/incoming", nil)
	var incoming struct {
		CallID         string `json:"callId"`
		CallerDeviceID string `json:"callerDeviceId"`
		CallerName     string `json:"callerName"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &incoming); err != nil {
		t.Fatal(err)
	}
	if incoming.CallID != call.CallID || incoming.CallerDeviceID != ada.DeviceID || incoming.CallerName != "Ada" {
		t.Fatalf("incoming payload: %#v", incoming)
	}

	rec = doJSON(t, h, http.MethodPost, "/api/calls/"+call.CallID+"/end", nil)
	var ended struct {
		Status string `json:"status"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &ended); err != nil {
		t.Fatal(err)
	}
	if ended.Status != "ringing" {
		t.Fatalf("end before accept should leave the call ringing, got %s", ended.Status)
	}

	doJSON(t, h, http.MethodPost, "/api/calls/"+call.CallID+"/accept", nil)
	rec = doJSON(t, h, http.MethodPost, "/api/calls/"+call.CallID+"/end", nil)
	if err := json.Unmarshal(rec.Body.Bytes(), &ended); err != nil {
		t.Fatal(err)
	}
	if ended.Status != "ended" {
		t.Fatalf("expected ended, got %s", ended.Status)
	}
	rec = doJSON(t, h, http.MethodPost, "/api/calls/"+call.CallID+"/end", nil)
	if err := json.Unmarshal(rec.Body.Bytes(), &ended); err != nil {
		t.Fatal(err)
	}
	if ended.Status != "ended" {
		t.Fatalf("second end should stay ended, got %s", ended.Status)
	}
}

func TestPresenceWritesDoNotLock(t *testing.T) {
	h := setupTestDB(t)
	rec := doJSON(t, h, http.MethodPost, "/api/rooms", nil)
	var room struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &room); err != nil {
		t.Fatal(err)
	}
	rec = doJSON(t, h, http.MethodPost, "/api/devices", map[string]string{
		"roomId": room.ID, "name": "Ada",
	})
	var dev struct {
		DeviceID string `json:"deviceId"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &dev); err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	errs := make(chan int, 8)
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			res := doJSON(t, h, http.MethodPost, "/api/presence", map[string]string{
				"deviceId": dev.DeviceID, "roomId": room.ID, "state": "online", "name": "Ada",
			})
			if res.Code != http.StatusOK {
				errs <- res.Code
			}
		}()
	}
	wg.Wait()
	close(errs)
	for code := range errs {
		t.Fatalf("concurrent presence returned %d", code)
	}
}
