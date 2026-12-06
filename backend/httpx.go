package main

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"github.com/gorilla/mux"
)

func (a *App) Handler() http.Handler {
	r := mux.NewRouter()
	r.Use(corsMiddleware)
	reg := func(method, path string, h http.HandlerFunc) {
		r.HandleFunc(path, h).Methods(method, http.MethodOptions)
	}

	reg(http.MethodGet, "/api/vapid-public", a.getVAPID)
	reg(http.MethodGet, "/api/ice-servers", a.getICEServers)

	reg(http.MethodPost, "/api/rooms", a.createRoom)
	reg(http.MethodGet, "/api/rooms/{id}", a.getRoom)
	reg(http.MethodPatch, "/api/rooms/{id}", a.patchRoom)
	reg(http.MethodGet, "/api/rooms/{id}/devices", a.listRoomDevices)
	reg(http.MethodGet, "/api/rooms/{id}/incoming", a.getIncoming)

	reg(http.MethodGet, "/api/me/rooms", a.listMyRooms)

	reg(http.MethodPost, "/api/devices", a.registerDevice)
	reg(http.MethodDelete, "/api/devices/{id}/subscription", a.unregisterPush)
	reg(http.MethodPost, "/api/devices/{id}/heartbeat", a.heartbeat)

	reg(http.MethodPost, "/api/calls", a.startCall)
	reg(http.MethodGet, "/api/calls/{id}", a.getCallStatus)
	reg(http.MethodPost, "/api/calls/{id}/accept", a.acceptCall)
	reg(http.MethodPost, "/api/calls/{id}/reject", a.rejectCall)
	reg(http.MethodPost, "/api/calls/{id}/cancel", a.cancelCall)
	reg(http.MethodPost, "/api/calls/{id}/fail", a.failCall)

	return r
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if origin := r.Header.Get("Origin"); origin != "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		} else {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		w.Header().Set("Access-Control-Max-Age", "86400")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func readJSON(w http.ResponseWriter, r *http.Request, dst any, allowEmpty bool) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	err := json.NewDecoder(r.Body).Decode(dst)
	if err == io.EOF && allowEmpty {
		return true
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad request")
		return false
	}
	return true
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
