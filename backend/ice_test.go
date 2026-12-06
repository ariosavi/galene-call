package main

import (
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"testing"
	"time"
)

func TestIceServersEmptyWithoutConfig(t *testing.T) {
	t.Setenv("TURN_URLS", "")
	t.Setenv("TURN_SECRET", "")
	t.Setenv("TURN_USERNAME", "")
	t.Setenv("TURN_CREDENTIAL", "")
	if got := iceServers(time.Unix(0, 0)); len(got) != 0 {
		t.Fatalf("got %#v", got)
	}
}

func TestIceServersStaticCredential(t *testing.T) {
	t.Setenv("TURN_URLS", "stun:stun.example.org, turn:turn.example.org:443")
	t.Setenv("TURN_SECRET", "")
	t.Setenv("TURN_USERNAME", "galene")
	t.Setenv("TURN_CREDENTIAL", "secret")
	got := iceServers(time.Unix(0, 0))
	if len(got) != 1 {
		t.Fatalf("got %#v", got)
	}
	if len(got[0].URLs) != 2 || got[0].URLs[1] != "turn:turn.example.org:443" {
		t.Fatalf("urls %#v", got[0].URLs)
	}
	if got[0].Username != "galene" || got[0].Credential != "secret" {
		t.Fatalf("creds %#v", got[0])
	}
}

func TestIceServersHMAC(t *testing.T) {
	t.Setenv("TURN_URLS", "turn:turn.example.org:443?transport=tcp")
	t.Setenv("TURN_SECRET", "s3cret")
	t.Setenv("TURN_USERNAME", "galene")
	now := time.Unix(1_700_000_000, 0)
	got := iceServers(now)
	if len(got) != 1 {
		t.Fatalf("got %#v", got)
	}
	wantUser := "1700086400:galene"
	if got[0].Username != wantUser {
		t.Fatalf("username %q", got[0].Username)
	}
	mac := hmac.New(sha1.New, []byte("s3cret"))
	mac.Write([]byte(wantUser))
	want := base64.StdEncoding.EncodeToString(mac.Sum(nil))
	if got[0].Credential != want {
		t.Fatalf("credential %q want %q", got[0].Credential, want)
	}
}

func TestGetIceServersHTTP(t *testing.T) {
	h := setupTestDB(t)
	t.Setenv("TURN_URLS", "")
	rec := doJSON(t, h, http.MethodGet, "/api/ice-servers", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d %s", rec.Code, rec.Body.String())
	}
	var got []iceServer
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if len(got) != 0 {
		t.Fatalf("got %#v", got)
	}
}
