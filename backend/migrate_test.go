package main

import (
	"database/sql"
	"testing"
)

func TestLegacyMigrationNameStaysNull(t *testing.T) {
	dir := t.TempDir()
	path := dir + "/legacy.db"
	db, err := sql.Open("sqlite", "file:"+path)
	if err != nil {
		t.Fatal(err)
	}
	stmts := []string{
		`CREATE TABLE rooms (
			id TEXT PRIMARY KEY,
			code TEXT UNIQUE NOT NULL,
			galene_group TEXT NOT NULL,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE TABLE devices (
			id TEXT PRIMARY KEY,
			room_id TEXT NOT NULL,
			name TEXT,
			push_subscription TEXT,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			FOREIGN KEY(room_id) REFERENCES rooms(id)
		)`,
		`CREATE TABLE call_sessions (
			id TEXT PRIMARY KEY,
			room_id TEXT NOT NULL,
			caller_device_id TEXT NOT NULL,
			status TEXT NOT NULL,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			FOREIGN KEY(room_id) REFERENCES rooms(id)
		)`,
		`INSERT INTO rooms (id, code, galene_group, created_at) VALUES ('room1', 'room1', 'call-room1', '2026-01-02 03:04:05')`,
		`INSERT INTO devices (id, room_id, name, push_subscription, created_at) VALUES
			('dev-early', 'room1', 'Early', '{"endpoint":"https://push.example/e"}', '2026-01-02 03:04:05'),
			('dev-later', 'room1', 'Later', NULL, '2026-01-02 04:00:00')`,
		`INSERT INTO call_sessions (id, room_id, caller_device_id, status, created_at, updated_at) VALUES
			('call1', 'room1', 'dev-early', 'ringing', '2026-01-02 03:05:00', '2026-01-02 03:05:00')`,
	}
	for _, stmt := range stmts {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}

	db, err = openDB(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	var name sql.NullString
	if err := db.QueryRow(`SELECT name FROM rooms WHERE id = 'room1'`).Scan(&name); err != nil {
		t.Fatal(err)
	}
	if name.Valid {
		t.Fatalf("existing room name was rewritten to %q", name.String)
	}

	var dflt sql.NullString
	rows, err := db.Query(`PRAGMA table_info(rooms)`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var cid, notnull, pk int
		var col, ctype string
		var def sql.NullString
		if err := rows.Scan(&cid, &col, &ctype, &notnull, &def, &pk); err != nil {
			t.Fatal(err)
		}
		if col == "name" {
			dflt = def
		}
	}
	rows.Close()
	if dflt.Valid {
		t.Fatalf("name column default %q", dflt.String)
	}

	var userID, lastSeen, sub string
	if err := db.QueryRow(`SELECT user_id, last_seen, COALESCE(push_subscription, '') FROM devices WHERE id = 'dev-early'`).Scan(&userID, &lastSeen, &sub); err != nil {
		t.Fatal(err)
	}
	if userID != "dev-early" || lastSeen == "" || sub == "" {
		t.Fatalf("device migration: %s %s %s", userID, lastSeen, sub)
	}
	if columnExists(db, "devices", "room_id") {
		t.Fatal("room_id column still present")
	}

	var role string
	if err := db.QueryRow(`SELECT role FROM room_members WHERE room_id = 'room1' AND user_id = 'dev-early'`).Scan(&role); err != nil {
		t.Fatal(err)
	}
	if role != roleCreator {
		t.Fatalf("earliest member role %s", role)
	}
	if err := db.QueryRow(`SELECT role FROM room_members WHERE user_id = 'dev-later'`).Scan(&role); err != nil {
		t.Fatal(err)
	}
	if role != roleJoined {
		t.Fatalf("later member role %s", role)
	}

	var state, caller string
	if err := db.QueryRow(`SELECT state, caller_id FROM call_sessions WHERE id = 'call1'`).Scan(&state, &caller); err != nil {
		t.Fatal(err)
	}
	if state != stateRinging || caller != "dev-early" {
		t.Fatalf("call migration %s %s", state, caller)
	}

	if err := migrate(db); err != nil {
		t.Fatal(err)
	}
	if schemaVersion(db) != 1 {
		t.Fatalf("version %d", schemaVersion(db))
	}
}

func TestVAPIDKeysPersist(t *testing.T) {
	app, _ := newTestApp(t)
	app.cfg.vapidPub = ""
	app.cfg.vapidPriv = ""
	app.vapidPublic = ""
	app.vapidPrivate = ""
	if err := app.loadVAPID(); err != nil {
		t.Fatal(err)
	}
	pub, priv := app.vapidPublic, app.vapidPrivate
	if pub == "" || priv == "" {
		t.Fatal("empty keys")
	}
	app.vapidPublic, app.vapidPrivate = "", ""
	if err := app.loadVAPID(); err != nil {
		t.Fatal(err)
	}
	if app.vapidPublic != pub || app.vapidPrivate != priv {
		t.Fatal("keys changed across reloads")
	}
}
