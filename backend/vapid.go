package main

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"path/filepath"

	"github.com/SherClockHolmes/webpush-go"
)

func (a *App) loadVAPID() error {
	if a.cfg.vapidPub != "" || a.cfg.vapidPriv != "" {
		if a.cfg.vapidPub == "" || a.cfg.vapidPriv == "" {
			return errors.New("VAPID_PUBLIC and VAPID_PRIVATE must both be set")
		}
		a.vapidPublic = a.cfg.vapidPub
		a.vapidPrivate = a.cfg.vapidPriv
		log.Printf("loaded VAPID keys from environment")
		return nil
	}
	path := filepath.Join(a.cfg.dataDir, "vapid.json")
	if b, err := os.ReadFile(path); err == nil {
		var stored struct {
			PublicKey  string `json:"publicKey"`
			PrivateKey string `json:"privateKey"`
		}
		if err := json.Unmarshal(b, &stored); err != nil {
			return err
		}
		if stored.PublicKey == "" || stored.PrivateKey == "" {
			return errors.New("vapid.json is missing keys")
		}
		a.vapidPublic = stored.PublicKey
		a.vapidPrivate = stored.PrivateKey
		log.Printf("loaded VAPID keys from %s", path)
		return nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}

	priv, pub, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		return err
	}
	body, err := json.MarshalIndent(map[string]string{
		"publicKey":  pub,
		"privateKey": priv,
	}, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(a.cfg.dataDir, 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(path, append(body, '\n'), 0o600); err != nil {
		return err
	}
	a.vapidPublic = pub
	a.vapidPrivate = priv
	log.Printf("generated VAPID keys (public %s). Set VAPID_PUBLIC and VAPID_PRIVATE to keep them stable across hosts.", pub)
	return nil
}

func (a *App) getVAPID(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"publicKey": a.vapidPublic})
}
