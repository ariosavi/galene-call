package main

import (
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"net/http"
	"strconv"
)

type iceServer struct {
	URLs       any    `json:"urls"`
	Username   string `json:"username,omitempty"`
	Credential string `json:"credential,omitempty"`
}

func (a *App) getICEServers(w http.ResponseWriter, r *http.Request) {
	ident := "galene"
	if dev, err := a.deviceFromRequest(r); err == nil && dev != nil && dev.UserID != "" {
		ident = dev.UserID
	}
	writeJSON(w, http.StatusOK, a.iceServers(ident))
}

func (a *App) iceServers(ident string) []iceServer {
	cfg := a.cfg.ice
	out := make([]iceServer, 0, len(cfg.STUNURLs)+1)
	for _, u := range cfg.STUNURLs {
		out = append(out, iceServer{URLs: u})
	}
	if len(cfg.TURNURLs) == 0 {
		return out
	}
	var urls any
	if len(cfg.TURNURLs) == 1 {
		urls = cfg.TURNURLs[0]
	} else {
		urls = append([]string(nil), cfg.TURNURLs...)
	}
	turn := iceServer{URLs: urls}
	if cfg.TURNSecret != "" {
		if ident == "" {
			ident = "galene"
		}
		ttl := cfg.TURNTTL
		if ttl <= 0 {
			ttl = defaultTURNTTL
		}
		username := strconv.FormatInt(a.now().Add(ttl).Unix(), 10) + ":" + ident
		turn.Username = username
		turn.Credential = turnCredential(cfg.TURNSecret, username)
	} else if cfg.TURNUsername != "" || cfg.TURNPassword != "" {
		turn.Username = cfg.TURNUsername
		turn.Credential = cfg.TURNPassword
	}
	return append(out, turn)
}

// turnCredential is the coturn REST / use-auth-secret credential:
// base64(HMAC-SHA1(secret, username)).
func turnCredential(secret, username string) string {
	mac := hmac.New(sha1.New, []byte(secret))
	_, _ = mac.Write([]byte(username))
	return base64.StdEncoding.EncodeToString(mac.Sum(nil))
}
