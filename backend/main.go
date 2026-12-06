package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/gorilla/mux"
	"github.com/SherClockHolmes/webpush-go"
	_ "modernc.org/sqlite"
)

var (
	db              *sql.DB
	vapidPublicKey  string
	vapidPrivateKey string
	mu              sync.Mutex
)

type CallStatus string

const (
	StatusRinging   CallStatus = "ringing"
	StatusAccepted  CallStatus = "accepted"
	StatusRejected  CallStatus = "rejected"
	StatusCancelled CallStatus = "cancelled"
	StatusMissed    CallStatus = "missed"
	StatusFailed    CallStatus = "failed"
)

func main() {
	var err error

	dataDir := "/app/data"
	if err := os.MkdirAll(dataDir, 0755); err != nil {
		log.Fatal(err)
	}
	dbPath := filepath.Join(dataDir, "galene-call.db")

	db, err = sql.Open("sqlite", dbPath)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()

	if err := initDB(); err != nil {
		log.Fatal(err)
	}

	loadOrGenerateVAPID()

	go callTimeoutChecker()

	r := mux.NewRouter()
	r.HandleFunc("/api/vapid-public", getVapidPublic).Methods("GET")
	r.HandleFunc("/api/rooms", createRoom).Methods("POST")
	r.HandleFunc("/api/rooms/{code}", getRoom).Methods("GET")
	r.HandleFunc("/api/rooms/{id}/incoming", getIncomingCall).Methods("GET")
	r.HandleFunc("/api/devices", registerDevice).Methods("POST")
	r.HandleFunc("/api/calls", startCall).Methods("POST")
	r.HandleFunc("/api/calls/{id}/accept", acceptCall).Methods("POST")
	r.HandleFunc("/api/calls/{id}/reject", rejectCall).Methods("POST")
	r.HandleFunc("/api/calls/{id}/cancel", cancelCall).Methods("POST")
	r.HandleFunc("/api/calls/{id}", getCallStatus).Methods("GET")

	r.Use(corsMiddleware)

	addr := ":8080"
	if p := os.Getenv("PORT"); p != "" {
		addr = ":" + p
	}
	log.Printf("Backend listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, r))
}

func initDB() error {
	queries := []string{
		`CREATE TABLE IF NOT EXISTS rooms (
			id TEXT PRIMARY KEY,
			code TEXT UNIQUE NOT NULL,
			galene_group TEXT NOT NULL,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE TABLE IF NOT EXISTS devices (
			id TEXT PRIMARY KEY,
			room_id TEXT NOT NULL,
			name TEXT,
			push_subscription TEXT,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			FOREIGN KEY(room_id) REFERENCES rooms(id)
		)`,
		`CREATE TABLE IF NOT EXISTS call_sessions (
			id TEXT PRIMARY KEY,
			room_id TEXT NOT NULL,
			caller_device_id TEXT NOT NULL,
			status TEXT NOT NULL,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			FOREIGN KEY(room_id) REFERENCES rooms(id)
		)`,
	}
	for _, q := range queries {
		if _, err := db.Exec(q); err != nil {
			return err
		}
	}
	return nil
}

func loadOrGenerateVAPID() {
	if pub := os.Getenv("VAPID_PUBLIC"); pub != "" {
		vapidPublicKey = pub
		vapidPrivateKey = os.Getenv("VAPID_PRIVATE")
		log.Println("Loaded VAPID keys from environment")
		return
	}
	priv, pub, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		log.Fatal(err)
	}
	vapidPrivateKey = priv
	vapidPublicKey = pub
	log.Printf("Generated new VAPID keys. Public key: %s", vapidPublicKey)
	log.Println("For production, set VAPID_PUBLIC and VAPID_PRIVATE environment variables")
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == "OPTIONS" {
			w.WriteHeader(http.StatusOK)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func getVapidPublic(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"publicKey": vapidPublicKey})
}

func createRoom(w http.ResponseWriter, r *http.Request) {
	code := fmt.Sprintf("%x", time.Now().UnixNano())[:8]
	id := code
	galeneGroup := "call-" + code

	_, err := db.Exec("INSERT INTO rooms (id, code, galene_group) VALUES (?, ?, ?)", id, code, galeneGroup)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	// Create Galene group file with open present permission
	groupsDir := os.Getenv("GALENE_GROUPS_DIR")
	if groupsDir == "" {
		groupsDir = "/galene-groups"
	}
	if err := os.MkdirAll(groupsDir, 0755); err != nil {
		log.Printf("mkdir groups: %v", err)
	} else {
		groupDef := map[string]any{
			"wildcard-user": map[string]any{
				"password":     map[string]string{"type": "wildcard"},
				"permissions": "present",
			},
			"public": true,
		}
		groupJSON, _ := json.MarshalIndent(groupDef, "", "  ")
		groupPath := filepath.Join(groupsDir, galeneGroup+".json")
		if err := os.WriteFile(groupPath, groupJSON, 0644); err != nil {
			log.Printf("write group file %s: %v", groupPath, err)
		} else {
			log.Printf("Created Galene group %s", galeneGroup)
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{
		"id":          id,
		"code":        code,
		"link":        "/c/" + code,
		"galeneGroup": galeneGroup,
	})
}

func getRoom(w http.ResponseWriter, r *http.Request) {
	code := mux.Vars(r)["code"]
	var id, galeneGroup string
	err := db.QueryRow("SELECT id, galene_group FROM rooms WHERE code = ?", code).Scan(&id, &galeneGroup)
	if err != nil {
		http.Error(w, "room not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{
		"id":          id,
		"code":        code,
		"galeneGroup": galeneGroup,
	})
}

func getIncomingCall(w http.ResponseWriter, r *http.Request) {
	roomID := mux.Vars(r)["id"]
	var callID, status string
	err := db.QueryRow(`
		SELECT id, status FROM call_sessions
		WHERE room_id = ? AND status = ?
		ORDER BY created_at DESC LIMIT 1
	`, roomID, StatusRinging).Scan(&callID, &status)
	if err != nil {
		if err == sql.ErrNoRows {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]string{})
			return
		}
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{
		"callId": callID,
		"status": status,
	})
}

func registerDevice(w http.ResponseWriter, r *http.Request) {
	var req struct {
		DeviceID     string          `json:"deviceId"`
		RoomID       string          `json:"roomId"`
		Name         string          `json:"name"`
		Subscription json.RawMessage `json:"subscription"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	subJSON := string(req.Subscription)
	if subJSON == "null" || subJSON == "" {
		subJSON = ""
	}
	deviceID := req.DeviceID

	if deviceID == "" {
		deviceID = fmt.Sprintf("%x", time.Now().UnixNano())
		_, err := db.Exec("INSERT INTO devices (id, room_id, name, push_subscription) VALUES (?, ?, ?, ?)",
			deviceID, req.RoomID, req.Name, subJSON)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	} else {
		res, err := db.Exec("UPDATE devices SET name = ?, push_subscription = ? WHERE id = ? AND room_id = ?",
			req.Name, subJSON, deviceID, req.RoomID)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			_, err = db.Exec("INSERT INTO devices (id, room_id, name, push_subscription) VALUES (?, ?, ?, ?)",
				deviceID, req.RoomID, req.Name, subJSON)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"deviceId": deviceID})
}

func startCall(w http.ResponseWriter, r *http.Request) {
	var req struct {
		RoomID         string `json:"roomId"`
		CallerDeviceID string `json:"callerDeviceId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	callID := fmt.Sprintf("%x", time.Now().UnixNano())
	_, err := db.Exec(`INSERT INTO call_sessions (id, room_id, caller_device_id, status)
		VALUES (?, ?, ?, ?)`, callID, req.RoomID, req.CallerDeviceID, StatusRinging)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	go sendIncomingCallPush(req.RoomID, req.CallerDeviceID, callID)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"callId": callID, "status": string(StatusRinging)})
}

func sendIncomingCallPush(roomID, callerDeviceID, callID string) {
	rows, err := db.Query("SELECT id, push_subscription FROM devices WHERE room_id = ? AND id != ?", roomID, callerDeviceID)
	if err != nil {
		log.Printf("query devices: %v", err)
		return
	}
	defer rows.Close()

	for rows.Next() {
		var devID, subJSON string
		if err := rows.Scan(&devID, &subJSON); err != nil || subJSON == "" || subJSON == "null" {
			continue
		}
		var sub webpush.Subscription
		if err := json.Unmarshal([]byte(subJSON), &sub); err != nil {
			continue
		}
		payload, _ := json.Marshal(map[string]string{
			"type":   "incoming-call",
			"callId": callID,
			"roomId": roomID,
		})
		_, err := webpush.SendNotification(payload, &sub, &webpush.Options{
			Subscriber:      "mailto:admin@galene-call.example",
			VAPIDPublicKey:  vapidPublicKey,
			VAPIDPrivateKey: vapidPrivateKey,
			TTL:             30,
		})
		if err != nil {
			log.Printf("push to %s failed: %v", devID, err)
		}
	}
}

func updateCallStatus(callID string, status CallStatus) error {
	_, err := db.Exec("UPDATE call_sessions SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", status, callID)
	return err
}

func acceptCall(w http.ResponseWriter, r *http.Request) {
	callID := mux.Vars(r)["id"]
	if err := updateCallStatus(callID, StatusAccepted); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"status": string(StatusAccepted)})
}

func rejectCall(w http.ResponseWriter, r *http.Request) {
	callID := mux.Vars(r)["id"]
	if err := updateCallStatus(callID, StatusRejected); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"status": string(StatusRejected)})
}

func cancelCall(w http.ResponseWriter, r *http.Request) {
	callID := mux.Vars(r)["id"]
	if err := updateCallStatus(callID, StatusCancelled); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"status": string(StatusCancelled)})
}

func getCallStatus(w http.ResponseWriter, r *http.Request) {
	callID := mux.Vars(r)["id"]
	var status string
	err := db.QueryRow("SELECT status FROM call_sessions WHERE id = ?", callID).Scan(&status)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"status": status})
}

func callTimeoutChecker() {
	ticker := time.NewTicker(5 * time.Second)
	for range ticker.C {
		_, err := db.Exec(`
			UPDATE call_sessions
			SET status = ?, updated_at = CURRENT_TIMESTAMP
			WHERE status = ? AND created_at < datetime('now', '-45 seconds')
		`, StatusMissed, StatusRinging)
		if err != nil {
			log.Printf("timeout checker: %v", err)
		}
	}
}
