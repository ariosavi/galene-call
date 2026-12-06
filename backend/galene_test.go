package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestGaleneGroupGrantsPresentToBothCallers(t *testing.T) {
	app, _ := newTestApp(t)
	alice := app.register(t, "Alice", "", "")
	room := app.createNamedRoom(t, alice.token, "Call")
	bob := app.register(t, "Bob", "", room.ID)
	_ = bob

	path := filepath.Join(app.cfg.groupsDir, room.GaleneGroup+".json")
	body, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var group galeneGroupFile
	if err := json.Unmarshal(body, &group); err != nil {
		t.Fatal(err)
	}
	if group.Public {
		t.Fatal("group is publicly listed")
	}
	if group.MaxClients < 2 {
		t.Fatalf("max-clients %d does not fit both callers", group.MaxClients)
	}
	if group.WildcardUser == nil || group.WildcardUser.Permissions != "present" || group.WildcardUser.Password.Type != "wildcard" {
		t.Fatalf("wildcard user: %+v", group.WildcardUser)
	}

	for _, username := range []string{"alice", "bob", alice.user, bob.user} {
		name, ok := group.namedPermission(username)
		if !ok {
			t.Fatalf("%s has no permission", username)
		}
		perms := expandGalenePermission(name)
		if !allowsPresent(perms) {
			t.Fatalf("%s cannot present: %v", username, perms)
		}
		for _, p := range perms {
			if p == "op" || p == "admin" {
				t.Fatalf("%s has %s", username, p)
			}
		}
	}

	rr := app.do("GET", "/ws", "", nil)
	if rr.Code != 404 {
		t.Fatalf("/ws handled by backend: %d", rr.Code)
	}
	rr = app.do("GET", "/galene/ws", "", nil)
	if rr.Code != 404 {
		t.Fatalf("/galene/ws handled by backend: %d", rr.Code)
	}
}
