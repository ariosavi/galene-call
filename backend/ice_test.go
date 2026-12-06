package main

import (
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestICEServersDefaultIsSTUNOnly(t *testing.T) {
	app, _ := newTestApp(t)
	rr := app.do(http.MethodGet, "/api/ice-servers", "", nil)
	if rr.Code != http.StatusOK {
		t.Fatal(rr.Body.String())
	}
	var servers []map[string]any
	if err := jsonUnmarshal(rr.Body.Bytes(), &servers); err != nil {
		t.Fatal(err)
	}
	if len(servers) != 1 {
		t.Fatalf("expected STUN only, got %#v", servers)
	}
	if servers[0]["urls"] != defaultSTUN {
		t.Fatalf("stun: %#v", servers[0])
	}
	if _, ok := servers[0]["username"]; ok {
		t.Fatalf("default server has TURN credentials: %#v", servers[0])
	}
	if _, ok := servers[0]["credential"]; ok {
		t.Fatalf("default server has a credential: %#v", servers[0])
	}
}

func TestICEServers(t *testing.T) {
	cfg := iceConfigFromEnv(func(key string) string {
		switch key {
		case "TURN_URLS":
			return "turn:turn.example.com:3478, turns:turn.example.com:5349"
		case "TURN_SECRET":
			return "secret"
		case "TURN_USERNAME":
			return "static-user"
		case "TURN_PASSWORD":
			return "static-pass"
		case "TURN_CREDENTIAL_TTL":
			return "120"
		default:
			return ""
		}
	})
	if cfg.TURNTTL != 120*time.Second {
		t.Fatalf("ttl %s", cfg.TURNTTL)
	}
	if len(cfg.STUNURLs) != 1 || cfg.STUNURLs[0] != defaultSTUN {
		t.Fatalf("stun: %#v", cfg.STUNURLs)
	}

	app, _ := newTestApp(t)
	now := fixedNow()
	app.setNow(func() time.Time { return now })
	app.cfg.ice = cfg
	alice := app.register(t, "Alice", "", "")

	rr := app.do(http.MethodGet, "/api/ice-servers", alice.token, nil)
	if rr.Code != http.StatusOK {
		t.Fatal(rr.Body.String())
	}
	var servers []map[string]any
	if err := jsonUnmarshal(rr.Body.Bytes(), &servers); err != nil {
		t.Fatal(err)
	}
	if len(servers) != 2 {
		t.Fatalf("servers: %#v", servers)
	}
	if servers[0]["urls"] != defaultSTUN {
		t.Fatalf("stun entry: %#v", servers[0])
	}
	turn := servers[1]
	urls, ok := turn["urls"].([]any)
	if !ok || len(urls) != 2 {
		t.Fatalf("turn urls: %#v", turn["urls"])
	}
	user := turn["username"].(string)
	cred := turn["credential"].(string)
	expStr, ident, ok := strings.Cut(user, ":")
	if !ok || ident != alice.user {
		t.Fatalf("username %s", user)
	}
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil {
		t.Fatal(err)
	}
	if exp != now.Add(120*time.Second).Unix() {
		t.Fatalf("expiry %d", exp)
	}
	mac := hmac.New(sha1.New, []byte("secret"))
	mac.Write([]byte(user))
	want := base64.StdEncoding.EncodeToString(mac.Sum(nil))
	if cred != want {
		t.Fatalf("credential %s want %s", cred, want)
	}
	if cred == "static-pass" || user == "static-user" {
		t.Fatal("static credentials used despite TURN_SECRET")
	}

	app.cfg.ice.TURNSecret = ""
	rr = app.do(http.MethodGet, "/api/ice-servers", "", nil)
	if err := jsonUnmarshal(rr.Body.Bytes(), &servers); err != nil {
		t.Fatal(err)
	}
	turn = servers[1]
	if turn["username"] != "static-user" || turn["credential"] != "static-pass" {
		t.Fatalf("static turn: %#v", turn)
	}
}
