package main

import (
	"database/sql"
	"log"
	"sync"
	"time"
)

type App struct {
	db           *sql.DB
	cfg          config
	sender       pushSender
	vapidPublic  string
	vapidPrivate string

	mu    sync.Mutex
	nowFn func() time.Time
}

func newApp(db *sql.DB, cfg config) *App {
	a := &App{db: db, cfg: cfg}
	a.sender = &webPushSender{app: a}
	return a
}

func (a *App) now() time.Time {
	a.mu.Lock()
	fn := a.nowFn
	a.mu.Unlock()
	if fn != nil {
		return fn().UTC()
	}
	return time.Now().UTC()
}

func (a *App) setNow(fn func() time.Time) {
	a.mu.Lock()
	a.nowFn = fn
	a.mu.Unlock()
}

func (a *App) sweepLoop() {
	t := time.NewTicker(sweepInterval)
	defer t.Stop()
	for range t.C {
		if err := a.sweepMissed(); err != nil {
			log.Printf("sweep missed: %v", err)
		}
	}
}
