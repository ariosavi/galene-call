package main

import (
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

const iceCredentialTTL = 24 * time.Hour

// iceServer is the RTCIceServer object the browser consumes.
// credentialType is not included: coturn's use-auth-secret HMAC is expanded
// here into a normal username and password.
type iceServer struct {
	URLs       []string `json:"urls"`
	Username   string   `json:"username,omitempty"`
	Credential string   `json:"credential,omitempty"`
}

func getIceServers(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(iceServers(time.Now()))
}

// iceServers reads TURN configuration from the environment.
// An empty list tells the browser to keep the servers Galene sent in `joined`.
//
//	TURN_URLS        comma-separated stun: / turn: URLs (required to return anything)
//	TURN_SECRET      coturn use-auth-secret. Username becomes "<expiry>[:TURN_USERNAME]".
//	TURN_USERNAME    static username, or the suffix after the expiry when TURN_SECRET is set
//	TURN_CREDENTIAL  static password, used only when TURN_SECRET is unset
func iceServers(now time.Time) []iceServer {
	urls := splitCSV(os.Getenv("TURN_URLS"))
	if len(urls) == 0 {
		return []iceServer{}
	}
	server := iceServer{URLs: urls}
	secret := os.Getenv("TURN_SECRET")
	username := os.Getenv("TURN_USERNAME")
	if secret != "" {
		expiry := now.Add(iceCredentialTTL).Unix()
		if username != "" {
			server.Username = strings.Join([]string{itoa(expiry), username}, ":")
		} else {
			server.Username = itoa(expiry)
		}
		mac := hmac.New(sha1.New, []byte(secret))
		mac.Write([]byte(server.Username))
		server.Credential = base64.StdEncoding.EncodeToString(mac.Sum(nil))
	} else {
		server.Username = username
		server.Credential = os.Getenv("TURN_CREDENTIAL")
	}
	return []iceServer{server}
}

func splitCSV(value string) []string {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	parts := strings.Split(value, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part != "" {
			out = append(out, part)
		}
	}
	return out
}

func itoa(n int64) string {
	return strconv.FormatInt(n, 10)
}
