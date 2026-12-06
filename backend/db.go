package main

import (
	"database/sql"
	"fmt"
	"time"

	_ "modernc.org/sqlite"
)

func openDB(path string) (*sql.DB, error) {
	dsn := "file:" + path + "?_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	if err := db.Ping(); err != nil {
		db.Close()
		return nil, err
	}
	if err := migrate(db); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func migrate(db *sql.DB) error {
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
		version INTEGER PRIMARY KEY,
		applied_at TEXT NOT NULL
	)`); err != nil {
		return err
	}
	if schemaVersion(db) >= 1 {
		return nil
	}
	if !tableExists(db, "rooms") {
		if err := createFresh(db); err != nil {
			return err
		}
		return stampSchema(db, 1)
	}
	// Legacy database: rooms/devices/call_sessions from the original server.
	// name is added nullable with no default so existing rows stay NULL.
	if !columnExists(db, "rooms", "name") {
		if _, err := db.Exec(`ALTER TABLE rooms ADD COLUMN name TEXT`); err != nil {
			return err
		}
	}
	if columnExists(db, "devices", "room_id") {
		if err := migrateLegacyDevices(db); err != nil {
			return err
		}
	}
	if columnExists(db, "call_sessions", "status") {
		if err := migrateLegacyCalls(db); err != nil {
			return err
		}
	}
	if err := ensureIndexes(db); err != nil {
		return err
	}
	return stampSchema(db, 1)
}

func createFresh(db *sql.DB) error {
	stmts := []string{
		`CREATE TABLE rooms (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			galene_group TEXT NOT NULL,
			name TEXT,
			created_at TEXT NOT NULL
		)`,
		`CREATE TABLE devices (
			id TEXT PRIMARY KEY,
			user_id TEXT NOT NULL,
			name TEXT,
			push_subscription TEXT,
			token_hash TEXT,
			last_seen TEXT,
			created_at TEXT NOT NULL
		)`,
		`CREATE TABLE room_members (
			room_id TEXT NOT NULL,
			user_id TEXT NOT NULL,
			device_id TEXT,
			role TEXT NOT NULL CHECK (role IN ('creator', 'joined')),
			joined_at TEXT NOT NULL,
			last_activity_at TEXT NOT NULL,
			PRIMARY KEY (room_id, user_id),
			FOREIGN KEY (room_id) REFERENCES rooms(id)
		)`,
		`CREATE TABLE call_sessions (
			id TEXT PRIMARY KEY,
			room_id TEXT NOT NULL,
			caller_id TEXT NOT NULL,
			callee_id TEXT,
			caller_device_id TEXT,
			state TEXT NOT NULL CHECK (state IN ('ringing', 'accepted', 'rejected', 'missed', 'cancelled', 'failed')),
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			FOREIGN KEY (room_id) REFERENCES rooms(id)
		)`,
	}
	for _, stmt := range stmts {
		if _, err := db.Exec(stmt); err != nil {
			return err
		}
	}
	return ensureIndexes(db)
}

func ensureIndexes(db *sql.DB) error {
	stmts := []string{
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_room_one_creator ON room_members(room_id) WHERE role = 'creator'`,
		`CREATE INDEX IF NOT EXISTS idx_members_user ON room_members(user_id)`,
		`CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(user_id)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_token ON devices(token_hash) WHERE token_hash IS NOT NULL`,
		`CREATE INDEX IF NOT EXISTS idx_calls_room_state ON call_sessions(room_id, state)`,
	}
	for _, stmt := range stmts {
		if _, err := db.Exec(stmt); err != nil {
			return err
		}
	}
	return nil
}

func migrateLegacyDevices(db *sql.DB) error {
	rows, err := db.Query(`SELECT id, room_id, COALESCE(name, ''), COALESCE(push_subscription, ''), COALESCE(created_at, '') FROM devices`)
	if err != nil {
		return err
	}
	type oldDev struct {
		id, roomID, name, sub, created string
	}
	var devs []oldDev
	for rows.Next() {
		var d oldDev
		if err := rows.Scan(&d.id, &d.roomID, &d.name, &d.sub, &d.created); err != nil {
			rows.Close()
			return err
		}
		devs = append(devs, d)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	if _, err := db.Exec(`PRAGMA foreign_keys=OFF`); err != nil {
		return err
	}
	defer db.Exec(`PRAGMA foreign_keys=ON`)

	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS room_members (
		room_id TEXT NOT NULL,
		user_id TEXT NOT NULL,
		device_id TEXT,
		role TEXT NOT NULL CHECK (role IN ('creator', 'joined')),
		joined_at TEXT NOT NULL,
		last_activity_at TEXT NOT NULL,
		PRIMARY KEY (room_id, user_id),
		FOREIGN KEY (room_id) REFERENCES rooms(id)
	)`); err != nil {
		return err
	}

	earliest := map[string]string{}
	earliestAt := map[string]string{}
	for _, d := range devs {
		created := normalizeTimeString(d.created)
		if created == "" {
			created = formatTime(time.Now().UTC())
		}
		if prev, ok := earliestAt[d.roomID]; !ok || created < prev {
			earliest[d.roomID] = d.id
			earliestAt[d.roomID] = created
		}
	}
	for _, d := range devs {
		created := normalizeTimeString(d.created)
		if created == "" {
			created = formatTime(time.Now().UTC())
		}
		role := "joined"
		if earliest[d.roomID] == d.id {
			role = "creator"
		}
		if _, err := tx.Exec(`INSERT OR IGNORE INTO room_members
			(room_id, user_id, device_id, role, joined_at, last_activity_at)
			VALUES (?, ?, ?, ?, ?, ?)`,
			d.roomID, d.id, d.id, role, created, created); err != nil {
			return err
		}
	}

	if _, err := tx.Exec(`CREATE TABLE devices_v2 (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL,
		name TEXT,
		push_subscription TEXT,
		token_hash TEXT,
		last_seen TEXT,
		created_at TEXT NOT NULL
	)`); err != nil {
		return err
	}
	for _, d := range devs {
		created := normalizeTimeString(d.created)
		if created == "" {
			created = formatTime(time.Now().UTC())
		}
		var sub any
		if d.sub != "" && d.sub != "null" {
			sub = d.sub
		}
		var name any
		if d.name != "" {
			name = d.name
		}
		// last_seen starts at created_at; the TTL then marks idle legacy devices offline.
		if _, err := tx.Exec(`INSERT INTO devices_v2
			(id, user_id, name, push_subscription, token_hash, last_seen, created_at)
			VALUES (?, ?, ?, ?, NULL, ?, ?)`,
			d.id, d.id, name, sub, created, created); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`DROP TABLE devices`); err != nil {
		return err
	}
	if _, err := tx.Exec(`ALTER TABLE devices_v2 RENAME TO devices`); err != nil {
		return err
	}
	return tx.Commit()
}

func migrateLegacyCalls(db *sql.DB) error {
	rows, err := db.Query(`SELECT id, room_id, caller_device_id, status, COALESCE(created_at, ''), COALESCE(updated_at, '') FROM call_sessions`)
	if err != nil {
		return err
	}
	type oldCall struct {
		id, roomID, caller, status, created, updated string
	}
	var calls []oldCall
	for rows.Next() {
		var c oldCall
		if err := rows.Scan(&c.id, &c.roomID, &c.caller, &c.status, &c.created, &c.updated); err != nil {
			rows.Close()
			return err
		}
		calls = append(calls, c)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	if _, err := db.Exec(`PRAGMA foreign_keys=OFF`); err != nil {
		return err
	}
	defer db.Exec(`PRAGMA foreign_keys=ON`)

	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.Exec(`CREATE TABLE call_sessions_v2 (
		id TEXT PRIMARY KEY,
		room_id TEXT NOT NULL,
		caller_id TEXT NOT NULL,
		callee_id TEXT,
		caller_device_id TEXT,
		state TEXT NOT NULL,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		FOREIGN KEY (room_id) REFERENCES rooms(id)
	)`); err != nil {
		return err
	}
	for _, c := range calls {
		created := normalizeTimeString(c.created)
		updated := normalizeTimeString(c.updated)
		if created == "" {
			created = formatTime(time.Now().UTC())
		}
		if updated == "" {
			updated = created
		}
		if _, err := tx.Exec(`INSERT INTO call_sessions_v2
			(id, room_id, caller_id, callee_id, caller_device_id, state, created_at, updated_at)
			VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`,
			c.id, c.roomID, c.caller, c.caller, c.status, created, updated); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`DROP TABLE call_sessions`); err != nil {
		return err
	}
	if _, err := tx.Exec(`ALTER TABLE call_sessions_v2 RENAME TO call_sessions`); err != nil {
		return err
	}
	return tx.Commit()
}

func schemaVersion(db *sql.DB) int {
	var v int
	if err := db.QueryRow(`SELECT COALESCE(MAX(version), 0) FROM schema_migrations`).Scan(&v); err != nil {
		return 0
	}
	return v
}

func stampSchema(db *sql.DB, v int) error {
	_, err := db.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, v, formatTime(time.Now().UTC()))
	return err
}

func tableExists(db *sql.DB, name string) bool {
	var n int
	err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?`, name).Scan(&n)
	return err == nil && n > 0
}

func columnExists(db *sql.DB, table, col string) bool {
	switch table {
	case "rooms", "devices", "call_sessions", "room_members":
	default:
		return false
	}
	rows, err := db.Query(fmt.Sprintf("PRAGMA table_info(%s)", table))
	if err != nil {
		return false
	}
	defer rows.Close()
	for rows.Next() {
		var cid, notnull, pk int
		var name, ctype string
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
			return false
		}
		if name == col {
			return true
		}
	}
	return false
}
