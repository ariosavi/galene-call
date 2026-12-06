package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestTimingConstants(t *testing.T) {
	if ringTimeout != 45*time.Second {
		t.Fatalf("ring timeout %s", ringTimeout)
	}
	if presenceOfflineTTL != 60*time.Second {
		t.Fatalf("presence ttl %s", presenceOfflineTTL)
	}
	if heartbeatInterval != 25*time.Second {
		t.Fatalf("heartbeat %s", heartbeatInterval)
	}
}

func TestCallStateMachine(t *testing.T) {
	app, _ := newTestApp(t)
	now := fixedNow()
	app.setNow(func() time.Time { return now })

	alice := app.register(t, "Alice", "", "")
	room := app.createNamedRoom(t, alice.token, "Home")
	bob := app.register(t, "Bob", "", room.ID)

	rr := app.do(http.MethodPost, "/api/calls", "", map[string]any{"room_id": room.ID})
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated start: %d", rr.Code)
	}

	rr = app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"roomId": room.ID})
	if rr.Code != http.StatusCreated {
		t.Fatalf("start: %d %s", rr.Code, rr.Body.String())
	}
	started := decode(t, rr)
	callID := started["id"].(string)
	if started["state"] != stateRinging || started["status"] != stateRinging || started["callId"] != callID {
		t.Fatalf("start shape: %#v", started)
	}
	if started["caller_id"] != alice.user || started["room_id"] != room.ID || started["callee_id"] != nil {
		t.Fatalf("start ids: %#v", started)
	}

	// Duplicate start while ringing returns the same session and does not fork a second call.
	rr = app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"room_id": room.ID})
	if rr.Code != http.StatusOK || decode(t, rr)["id"] != callID {
		t.Fatalf("idempotent start: %d %s", rr.Code, rr.Body.String())
	}

	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/accept", alice.token, map[string]any{})
	if rr.Code != http.StatusConflict {
		t.Fatalf("caller accept: %d %s", rr.Code, rr.Body.String())
	}

	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/reject", alice.token, map[string]any{})
	if rr.Code != http.StatusConflict {
		t.Fatalf("caller reject: %d", rr.Code)
	}

	stranger := app.register(t, "Eve", "", "")
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/accept", stranger.token, map[string]any{})
	if rr.Code != http.StatusForbidden {
		t.Fatalf("non-member accept: %d", rr.Code)
	}

	rr = app.do(http.MethodPost, "/api/calls/does-not-exist/accept", bob.token, map[string]any{})
	if rr.Code != http.StatusNotFound {
		t.Fatalf("missing call: %d", rr.Code)
	}

	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/accept", bob.token, map[string]any{})
	if rr.Code != http.StatusOK {
		t.Fatalf("accept: %d %s", rr.Code, rr.Body.String())
	}
	accepted := decode(t, rr)
	if accepted["state"] != stateAccepted || accepted["callee_id"] != bob.user || accepted["caller_id"] != alice.user {
		t.Fatalf("accepted: %#v", accepted)
	}

	// Duplicate accept is idempotent, including a late retry from the caller.
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/accept", bob.token, map[string]any{})
	if rr.Code != http.StatusOK || decode(t, rr)["state"] != stateAccepted {
		t.Fatalf("duplicate accept: %d %s", rr.Code, rr.Body.String())
	}
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/accept", alice.token, map[string]any{})
	if rr.Code != http.StatusOK || decode(t, rr)["callee_id"] != bob.user {
		t.Fatalf("late accept: %d %s", rr.Code, rr.Body.String())
	}

	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/reject", bob.token, map[string]any{})
	if rr.Code != http.StatusConflict || decode(t, rr)["state"] != stateAccepted {
		t.Fatalf("reject after accept: %d %s", rr.Code, rr.Body.String())
	}

	// Either participant can end an accepted call. A second cancel is a no-op.
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/cancel", bob.token, map[string]any{})
	if rr.Code != http.StatusOK || decode(t, rr)["state"] != stateCancelled {
		t.Fatalf("hangup: %d %s", rr.Code, rr.Body.String())
	}
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/cancel", bob.token, map[string]any{})
	if rr.Code != http.StatusOK || decode(t, rr)["state"] != stateCancelled {
		t.Fatalf("duplicate cancel: %d %s", rr.Code, rr.Body.String())
	}
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/accept", bob.token, map[string]any{})
	if rr.Code != http.StatusConflict {
		t.Fatalf("accept after cancel: %d", rr.Code)
	}

	// A new call can be rejected, and only the caller can cancel it while it is ringing.
	rr = app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"room_id": room.ID})
	callID = decode(t, rr)["id"].(string)
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/cancel", bob.token, map[string]any{})
	if rr.Code != http.StatusConflict {
		t.Fatalf("callee cancel ringing: %d", rr.Code)
	}
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/reject", bob.token, map[string]any{})
	if rr.Code != http.StatusOK || decode(t, rr)["state"] != stateRejected || decode(t, rr)["callee_id"] != bob.user {
		t.Fatalf("reject: %d %s", rr.Code, rr.Body.String())
	}
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/reject", bob.token, map[string]any{})
	if rr.Code != http.StatusOK || decode(t, rr)["state"] != stateRejected {
		t.Fatalf("duplicate reject: %d %s", rr.Code, rr.Body.String())
	}
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/accept", bob.token, map[string]any{})
	if rr.Code != http.StatusConflict {
		t.Fatalf("late accept after reject: %d", rr.Code)
	}

	rr = app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"room_id": room.ID})
	callID = decode(t, rr)["id"].(string)
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/fail", alice.token, map[string]any{})
	if rr.Code != http.StatusOK || decode(t, rr)["state"] != stateFailed {
		t.Fatalf("fail: %d %s", rr.Code, rr.Body.String())
	}

	// Cookie auth, which a service worker sends on same-origin fetch.
	rr = app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"room_id": room.ID})
	callID = decode(t, rr)["id"].(string)
	req := httptestNew(http.MethodPost, "/api/calls/"+callID+"/accept", nil)
	req.AddCookie(&http.Cookie{Name: tokenCookie, Value: bob.token})
	res := httptest.NewRecorder()
	app.Handler().ServeHTTP(res, req)
	if res.Code != http.StatusOK || decode(t, res)["state"] != stateAccepted {
		t.Fatalf("cookie accept: %d %s", res.Code, res.Body.String())
	}
}

func TestRingTimeoutMissed(t *testing.T) {
	app, push := newTestApp(t)
	now := fixedNow()
	app.setNow(func() time.Time { return now })

	alice := app.register(t, "Alice", "", "")
	room := app.createNamedRoom(t, alice.token, "")
	bob := app.register(t, "Bob", "", room.ID)
	sub := `{"endpoint":"https://push.example/bob","keys":{"p256dh":"k","auth":"a"}}`
	rr := app.do(http.MethodPost, "/api/devices", bob.token, map[string]any{
		"device_id":    bob.device,
		"name":         "Bob",
		"subscription": jsonRaw(sub),
	})
	if rr.Code != http.StatusOK {
		t.Fatalf("sub: %d %s", rr.Code, rr.Body.String())
	}

	rr = app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"room_id": room.ID})
	callID := decode(t, rr)["id"].(string)
	if len(push.all()) != 1 {
		t.Fatalf("pushes: %d", len(push.all()))
	}
	sent := push.all()[0]
	if sent.TTL != int(ringTimeout/time.Second) || sent.Urgency != pushUrgency || sent.Topic != callID {
		t.Fatalf("push opts: %+v", sent)
	}
	var payload pushBody
	if err := jsonUnmarshal(sent.Payload, &payload); err != nil {
		t.Fatal(err)
	}
	if payload.Type != pushIncoming || payload.CallID != callID || payload.RoomID != room.ID {
		t.Fatalf("payload: %+v", payload)
	}
	if payload.Caller.ID != alice.user || payload.Caller.Name != "Alice" {
		t.Fatalf("caller: %+v", payload.Caller)
	}
	if payload.URL != "/room/"+room.ID+"?call="+callID {
		t.Fatalf("url %s", payload.URL)
	}
	if payload.CreatedAt != formatTime(now) || payload.ExpiresAt != formatTime(now.Add(ringTimeout)) {
		t.Fatalf("times %s %s", payload.CreatedAt, payload.ExpiresAt)
	}
	if sent.Sub != sub {
		t.Fatalf("sent to caller or wrong sub: %s", sent.Sub)
	}

	now = now.Add(ringTimeout - time.Second)
	if err := app.sweepMissed(); err != nil {
		t.Fatal(err)
	}
	rr = app.do(http.MethodGet, "/api/calls/"+callID, "", nil)
	if decode(t, rr)["state"] != stateRinging {
		t.Fatalf("still ringing: %s", rr.Body.String())
	}

	now = now.Add(time.Second)
	push.reset()
	if err := app.sweepMissed(); err != nil {
		t.Fatal(err)
	}
	rr = app.do(http.MethodGet, "/api/calls/"+callID, "", nil)
	if decode(t, rr)["state"] != stateMissed {
		t.Fatalf("missed: %s", rr.Body.String())
	}
	if len(push.all()) != 1 {
		t.Fatalf("missed pushes: %+v", push.all())
	}
	if err := jsonUnmarshal(push.all()[0].Payload, &payload); err != nil {
		t.Fatal(err)
	}
	if payload.Type != pushMissed || payload.URL != "/room/"+room.ID+"?call="+callID {
		t.Fatalf("missed payload: %+v", payload)
	}

	// Cancelling a fresh ring notifies the other party and replaces the same topic.
	rr = app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"room_id": room.ID})
	callID = decode(t, rr)["id"].(string)
	push.reset()
	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/cancel", alice.token, map[string]any{})
	if rr.Code != http.StatusOK {
		t.Fatal(rr.Body.String())
	}
	if len(push.all()) != 1 {
		t.Fatalf("cancel pushes: %d", len(push.all()))
	}
	if err := jsonUnmarshal(push.all()[0].Payload, &payload); err != nil {
		t.Fatal(err)
	}
	if payload.Type != pushCancel || push.all()[0].Topic != callID || push.all()[0].Urgency != "high" {
		t.Fatalf("cancel payload: %+v %+v", payload, push.all()[0])
	}
}

func TestPushSubscriptionLifecycle(t *testing.T) {
	app, push := newTestApp(t)
	alice := app.register(t, "Alice", "", "")
	room := app.createNamedRoom(t, alice.token, "")
	bob := app.register(t, "Bob", "", room.ID)

	rr := app.do(http.MethodPost, "/api/devices", bob.token, map[string]any{
		"name":         "Bob",
		"subscription": map[string]any{"keys": map[string]string{}},
	})
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("bad sub: %d", rr.Code)
	}

	sub := `{"endpoint":"https://push.example/gone","keys":{"p256dh":"k","auth":"a"}}`
	rr = app.do(http.MethodPost, "/api/devices", bob.token, map[string]any{
		"name":         "Bob",
		"subscription": jsonRaw(sub),
	})
	if rr.Code != http.StatusOK {
		t.Fatal(rr.Body.String())
	}

	push.status = http.StatusGone
	rr = app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"room_id": room.ID})
	if rr.Code != http.StatusCreated {
		t.Fatal(rr.Body.String())
	}
	var left string
	if err := app.db.QueryRow(`SELECT COALESCE(push_subscription, '') FROM devices WHERE id = ?`, bob.device).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left != "" {
		t.Fatalf("subscription not cleared: %s", left)
	}

	// 404 is treated the same way. A successful send keeps the subscription.
	sub = `{"endpoint":"https://push.example/ok","keys":{"p256dh":"k","auth":"a"}}`
	rr = app.do(http.MethodPost, "/api/devices", bob.token, map[string]any{"name": "Bob", "subscription": jsonRaw(sub)})
	if rr.Code != http.StatusOK {
		t.Fatal(rr.Body.String())
	}
	push.status = http.StatusNotFound
	callID := decode(t, app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"room_id": room.ID}))["id"].(string)
	_ = app.do(http.MethodPost, "/api/calls/"+callID+"/cancel", alice.token, map[string]any{})
	if err := app.db.QueryRow(`SELECT COALESCE(push_subscription, '') FROM devices WHERE id = ?`, bob.device).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left != "" {
		t.Fatalf("404 did not clear subscription")
	}

	rr = app.do(http.MethodPost, "/api/devices", bob.token, map[string]any{"name": "Bob", "subscription": jsonRaw(sub)})
	push.status = http.StatusCreated
	_ = app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"room_id": room.ID})
	if err := app.db.QueryRow(`SELECT COALESCE(push_subscription, '') FROM devices WHERE id = ?`, bob.device).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left == "" {
		t.Fatal("successful push cleared subscription")
	}

	rr = app.do(http.MethodDelete, "/api/devices/"+bob.device+"/subscription", bob.token, nil)
	if rr.Code != http.StatusNoContent {
		t.Fatalf("unregister: %d", rr.Code)
	}
	rr = app.do(http.MethodDelete, "/api/devices/"+bob.device+"/subscription", bob.token, nil)
	if rr.Code != http.StatusNoContent {
		t.Fatalf("unregister again: %d", rr.Code)
	}
	if err := app.db.QueryRow(`SELECT COALESCE(push_subscription, '') FROM devices WHERE id = ?`, bob.device).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left != "" {
		t.Fatal("subscription remains")
	}
	rr = app.do(http.MethodDelete, "/api/devices/"+alice.device+"/subscription", bob.token, nil)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("unregister other: %d", rr.Code)
	}
}

func httptestNew(method, path string, body any) *http.Request {
	return httptest.NewRequest(method, path, nil)
}
