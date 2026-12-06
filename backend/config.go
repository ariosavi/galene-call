package main

import (
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	// ringTimeout is how long a call may stay ringing before it becomes missed.
	// Web Push TTL uses the same value.
	ringTimeout = 45 * time.Second

	// presenceOfflineTTL is the age of last_seen after which a device is offline.
	// Clients should heartbeat well inside this window.
	presenceOfflineTTL = 60 * time.Second

	// heartbeatInterval is the recommended client heartbeat period.
	heartbeatInterval = 25 * time.Second

	sweepInterval = 5 * time.Second

	maxRoomNameLen   = 64
	galeneMaxClients = 8

	tokenCookie = "gc_token"

	defaultSTUN       = "stun:stun.l.google.com:19302"
	defaultTURNTTL    = time.Hour
	defaultSubscriber = "mailto:admin@galene-call.example"
)

type config struct {
	dataDir    string
	groupsDir  string
	addr       string
	subscriber string
	vapidPub   string
	vapidPriv  string
	ice        iceConfig
}

type iceConfig struct {
	STUNURLs     []string
	TURNURLs     []string
	TURNUsername string
	TURNPassword string
	TURNSecret   string
	TURNTTL      time.Duration
}

func loadConfig() config {
	return config{
		dataDir:    envDefault("DATA_DIR", defaultDataDir()),
		groupsDir:  envDefault("GALENE_GROUPS_DIR", defaultGroupsDir()),
		addr:       ":" + envDefault("PORT", "8080"),
		subscriber: envDefault("VAPID_SUBSCRIBER", defaultSubscriber),
		vapidPub:   os.Getenv("VAPID_PUBLIC"),
		vapidPriv:  os.Getenv("VAPID_PRIVATE"),
		ice:        iceConfigFromEnv(os.Getenv),
	}
}

func envDefault(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func defaultDataDir() string {
	if fi, err := os.Stat("/app/data"); err == nil && fi.IsDir() {
		return "/app/data"
	}
	return "data"
}

func defaultGroupsDir() string {
	if err := os.MkdirAll("/galene-groups", 0o755); err == nil {
		return "/galene-groups"
	}
	return "galene-groups"
}

func iceConfigFromEnv(getenv func(string) string) iceConfig {
	stun := splitCSV(getenv("STUN_URLS"))
	if len(stun) == 0 {
		stun = []string{defaultSTUN}
	}
	ttl := defaultTURNTTL
	if raw := strings.TrimSpace(getenv("TURN_CREDENTIAL_TTL")); raw != "" {
		if sec, err := strconv.Atoi(raw); err == nil && sec >= 60 && sec <= 86400 {
			ttl = time.Duration(sec) * time.Second
		}
	}
	return iceConfig{
		STUNURLs:     stun,
		TURNURLs:     splitCSV(getenv("TURN_URLS")),
		TURNUsername: strings.TrimSpace(getenv("TURN_USERNAME")),
		TURNPassword: getenv("TURN_PASSWORD"),
		TURNSecret:   getenv("TURN_SECRET"),
		TURNTTL:      ttl,
	}
}

func splitCSV(s string) []string {
	var out []string
	for _, p := range strings.Split(s, ",") {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}
