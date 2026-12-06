package main

import (
	"net/http"
	"testing"
	"time"
)

func TestPresenceAndRoomList(t *testing.T) {
	app, _ := newTestApp(t)
	now := fixedNow()
	app.setNow(func() time.Time { return now })

	alice := app.register(t, "Alice", "", "")
	room := app.createNamedRoom(t, alice.token, "  Kitchen  ")
	if room.Name == nil || *room.Name != "Kitchen" || room.URL != "/c/"+room.Code || room.Link != room.URL {
		t.Fatalf("room view: %+v", room)
	}
	bob := app.register(t, "Bob", "", room.ID)
	// A second device for Bob shares his user id, so /api/me/rooms works across devices.
	bobPhone := app.register(t, "Bob phone", bob.user, room.ID)

	rr := app.do(http.MethodPost, "/api/devices/"+alice.device+"/heartbeat", "", nil)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("heartbeat auth: %d", rr.Code)
	}
	rr = app.do(http.MethodPost, "/api/devices/"+bob.device+"/heartbeat", alice.token, nil)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("heartbeat other device: %d", rr.Code)
	}

	now = now.Add(30 * time.Second)
	rr = app.do(http.MethodPost, "/api/devices/"+alice.device+"/heartbeat", alice.token, nil)
	if rr.Code != http.StatusOK || decode(t, rr)["last_seen"] != formatTime(now) {
		t.Fatalf("heartbeat: %d %s", rr.Code, rr.Body.String())
	}

	// 61s after Bob's registration and 31s after Alice's heartbeat: Bob is offline, Alice is online.
	now = now.Add(31 * time.Second)
	rr = app.do(http.MethodGet, "/api/rooms/"+room.ID+"/devices", alice.token, nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("devices: %d %s", rr.Code, rr.Body.String())
	}
	devices := decodeList(t, rr)
	byID := map[string]map[string]any{}
	for _, d := range devices {
		byID[d["device_id"].(string)] = d
		if _, ok := d["call_id"]; ok {
			t.Fatalf("call_id present while idle: %#v", d)
		}
	}
	if byID[alice.device]["status"] != presenceOnline || byID[bob.device]["status"] != presenceOffline {
		t.Fatalf("statuses: %#v", byID)
	}
	if byID[bobPhone.device]["status"] != presenceOffline || byID[bobPhone.device]["user_id"] != bob.user {
		t.Fatalf("bob phone: %#v", byID[bobPhone.device])
	}

	stranger := app.register(t, "Eve", "", "")
	rr = app.do(http.MethodGet, "/api/rooms/"+room.ID+"/devices", stranger.token, nil)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("non-member devices: %d", rr.Code)
	}

	rr = app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"room_id": room.ID})
	callID := decode(t, rr)["id"].(string)
	rr = app.do(http.MethodGet, "/api/rooms/"+room.ID+"/devices", bob.token, nil)
	devices = decodeList(t, rr)
	for _, d := range devices {
		switch d["device_id"] {
		case alice.device:
			if d["status"] != presenceInCall || d["call_id"] != callID {
				t.Fatalf("caller during ring: %#v", d)
			}
		case bob.device, bobPhone.device:
			if d["status"] == presenceInCall {
				t.Fatalf("callee should not be in_call while ringing: %#v", d)
			}
			if _, ok := d["call_id"]; ok {
				t.Fatalf("callee call_id: %#v", d)
			}
		}
	}

	rr = app.do(http.MethodPost, "/api/calls/"+callID+"/accept", bob.token, nil)
	if rr.Code != http.StatusOK {
		t.Fatal(rr.Body.String())
	}
	// in_call wins over a stale last_seen.
	now = now.Add(2 * time.Hour)
	rr = app.do(http.MethodGet, "/api/rooms/"+room.ID+"/devices", alice.token, nil)
	for _, d := range decodeList(t, rr) {
		if d["status"] != presenceInCall || d["call_id"] != callID {
			t.Fatalf("in call: %#v", d)
		}
	}

	rr = app.do(http.MethodGet, "/api/me/rooms", bobPhone.token, nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("me rooms: %d %s", rr.Code, rr.Body.String())
	}
	list := decodeList(t, rr)
	if len(list) != 1 {
		t.Fatalf("rooms: %#v", list)
	}
	if list[0]["role"] != roleJoined || list[0]["name"] != "Kitchen" || list[0]["url"] != "/c/"+room.Code {
		t.Fatalf("item: %#v", list[0])
	}
	peer := list[0]["peer"].(map[string]any)
	if peer["user_id"] != alice.user || peer["status"] != presenceInCall || peer["call_id"] != callID || peer["name"] != "Alice" {
		t.Fatalf("peer: %#v", peer)
	}

	rr = app.do(http.MethodGet, "/api/me/rooms", alice.token, nil)
	peer = decodeList(t, rr)[0]["peer"].(map[string]any)
	if peer["user_id"] != bob.user || peer["status"] != presenceInCall {
		t.Fatalf("alice peer: %#v", peer)
	}
	if decodeList(t, rr)[0]["role"] != roleCreator {
		t.Fatal(rr.Body.String())
	}

	_ = app.do(http.MethodPost, "/api/calls/"+callID+"/cancel", alice.token, nil)
	now = fixedNow().Add(3 * time.Hour)
	rr = app.do(http.MethodPost, "/api/devices/"+alice.device+"/heartbeat", alice.token, nil)
	rr = app.do(http.MethodGet, "/api/me/rooms", bob.token, nil)
	peer = decodeList(t, rr)[0]["peer"].(map[string]any)
	if peer["status"] != presenceOnline {
		t.Fatalf("alice back online: %#v", peer)
	}
	if _, ok := peer["call_id"]; ok {
		t.Fatalf("peer call_id after hangup: %#v", peer)
	}

	// A third member makes the room a group: peer is null.
	app.register(t, "Cara", "", room.ID)
	rr = app.do(http.MethodGet, "/api/me/rooms", alice.token, nil)
	if decodeList(t, rr)[0]["peer"] != nil {
		t.Fatalf("group peer: %s", rr.Body.String())
	}
}

func TestNamesAndPresenceFollowDisplayNames(t *testing.T) {
	app, _ := newTestApp(t)
	now := fixedNow()
	app.setNow(func() time.Time { return now })

	mostafa := app.register(t, "Mostafa", "", "")
	room := app.createNamedRoom(t, mostafa.token, "")
	if room.Name != nil || room.CreatorName == nil || *room.CreatorName != "Mostafa" {
		t.Fatalf("created name=%v creator=%v", room.Name, room.CreatorName)
	}

	ali := app.register(t, "Ali", "", room.ID)
	rr := app.do(http.MethodGet, "/api/rooms/"+room.Code, ali.token, nil)
	if rr.Code != http.StatusOK || decode(t, rr)["creator_name"] != "Mostafa" || decode(t, rr)["name"] != nil {
		t.Fatalf("shared link: %d %s", rr.Code, rr.Body.String())
	}

	rr = app.do(http.MethodGet, "/api/me/rooms", ali.token, nil)
	item := decodeList(t, rr)[0]
	if item["creator_name"] != "Mostafa" || item["name"] != nil {
		t.Fatalf("ali list: %s", rr.Body.String())
	}
	if item["peer"].(map[string]any)["name"] != "Mostafa" || item["peer"].(map[string]any)["status"] != presenceOnline {
		t.Fatalf("ali peer: %s", rr.Body.String())
	}

	rr = app.do(http.MethodGet, "/api/me/rooms", mostafa.token, nil)
	peer := decodeList(t, rr)[0]["peer"].(map[string]any)
	if peer["name"] != "Ali" || peer["status"] != presenceOnline {
		t.Fatalf("mostafa peer: %#v", peer)
	}

	// A room label is not the other person's name.
	rr = app.do(http.MethodPatch, "/api/rooms/"+room.ID, mostafa.token, map[string]string{"name": "Not Ali"})
	if rr.Code != http.StatusOK {
		t.Fatal(rr.Body.String())
	}
	rr = app.do(http.MethodGet, "/api/me/rooms", ali.token, nil)
	item = decodeList(t, rr)[0]
	if item["creator_name"] != "Mostafa" || item["peer"].(map[string]any)["name"] != "Mostafa" {
		t.Fatalf("label must not replace the creator's display name: %s", rr.Body.String())
	}

	// Heartbeats are not tied to the room page. After last_seen ages out,
	// a heartbeat alone brings that person back online for the other side.
	now = now.Add(61 * time.Second)
	rr = app.do(http.MethodGet, "/api/me/rooms", mostafa.token, nil)
	if decodeList(t, rr)[0]["peer"].(map[string]any)["status"] != presenceOffline {
		t.Fatalf("ali offline without a heartbeat: %s", rr.Body.String())
	}
	rr = app.do(http.MethodPost, "/api/devices/"+ali.device+"/heartbeat", ali.token, nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("heartbeat: %d %s", rr.Code, rr.Body.String())
	}
	rr = app.do(http.MethodGet, "/api/me/rooms", mostafa.token, nil)
	peer = decodeList(t, rr)[0]["peer"].(map[string]any)
	if peer["name"] != "Ali" || peer["status"] != presenceOnline {
		t.Fatalf("ali online after heartbeat: %#v", peer)
	}
}

func TestRoomNameMembershipAndOrder(t *testing.T) {
	app, _ := newTestApp(t)
	now := fixedNow()
	app.setNow(func() time.Time { return now })

	alice := app.register(t, "Alice", "", "")
	first := app.createNamedRoom(t, alice.token, "First")
	now = now.Add(time.Minute)
	second := app.createNamedRoom(t, alice.token, "Second")

	rr := app.do(http.MethodPatch, "/api/rooms/"+first.ID, "", map[string]string{"name": "Nope"})
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("patch auth: %d", rr.Code)
	}
	bob := app.register(t, "Bob", "", "")
	rr = app.do(http.MethodPatch, "/api/rooms/"+first.ID, bob.token, map[string]string{"name": "Nope"})
	if rr.Code != http.StatusForbidden {
		t.Fatalf("patch non-member: %d", rr.Code)
	}

	long := ""
	for i := 0; i < maxRoomNameLen+1; i++ {
		long += "á"
	}
	rr = app.do(http.MethodPatch, "/api/rooms/"+first.ID, alice.token, map[string]string{"name": long})
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("long name: %d %s", rr.Code, rr.Body.String())
	}
	rr = app.do(http.MethodPatch, "/api/rooms/"+first.ID, alice.token, map[string]string{"name": "Rena\nmed"})
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("control char: %d", rr.Code)
	}
	rr = app.do(http.MethodPatch, "/api/rooms/"+first.ID, alice.token, map[string]string{"name": "  Renamed  "})
	if rr.Code != http.StatusOK || decode(t, rr)["name"] != "Renamed" {
		t.Fatalf("rename: %d %s", rr.Code, rr.Body.String())
	}
	rr = app.do(http.MethodPatch, "/api/rooms/"+first.ID, alice.token, map[string]string{"name": "   "})
	if rr.Code != http.StatusOK || decode(t, rr)["name"] != nil {
		t.Fatalf("clear name: %d %s", rr.Code, rr.Body.String())
	}

	// Opening the room joins Bob. Call activity on the older room sorts it first.
	rr = app.do(http.MethodGet, "/api/rooms/"+first.Code, bob.token, nil)
	if rr.Code != http.StatusOK || decode(t, rr)["name"] != nil {
		t.Fatalf("get: %d %s", rr.Code, rr.Body.String())
	}
	now = now.Add(time.Minute)
	rr = app.do(http.MethodPost, "/api/calls", alice.token, map[string]any{"room_id": first.ID})
	if rr.Code != http.StatusCreated {
		t.Fatal(rr.Body.String())
	}
	rr = app.do(http.MethodGet, "/api/me/rooms", alice.token, nil)
	list := decodeList(t, rr)
	if len(list) != 2 || list[0]["id"] != first.ID || list[1]["id"] != second.ID {
		t.Fatalf("order: %s", rr.Body.String())
	}
	if list[0]["role"] != roleCreator || list[1]["peer"] != nil {
		t.Fatalf("creator rooms: %s", rr.Body.String())
	}
	rr = app.do(http.MethodGet, "/api/me/rooms", bob.token, nil)
	list = decodeList(t, rr)
	if len(list) != 1 || list[0]["id"] != first.ID || list[0]["role"] != roleJoined {
		t.Fatalf("bob rooms: %s", rr.Body.String())
	}
	if list[0]["peer"].(map[string]any)["status"] != presenceInCall {
		t.Fatalf("bob sees alice in call: %s", rr.Body.String())
	}

	// Unauthenticated create still returns a fixed link. The first member to open it is the creator.
	rr = app.do(http.MethodPost, "/api/rooms", "", nil)
	if rr.Code != http.StatusCreated {
		t.Fatalf("anon create: %d %s", rr.Code, rr.Body.String())
	}
	created := decode(t, rr)
	if created["link"] == "" || created["galeneGroup"] == "" || created["name"] != nil {
		t.Fatalf("anon room: %#v", created)
	}
	cara := app.register(t, "Cara", "", created["id"].(string))
	rr = app.do(http.MethodGet, "/api/me/rooms", cara.token, nil)
	if decodeList(t, rr)[0]["role"] != roleCreator {
		t.Fatalf("first joiner: %s", rr.Body.String())
	}
}
