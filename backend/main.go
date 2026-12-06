package main

import (
	"log"
	"net/http"
	"os"
	"path/filepath"
)

func main() {
	cfg := loadConfig()
	if err := os.MkdirAll(cfg.dataDir, 0o755); err != nil {
		log.Fatal(err)
	}
	db, err := openDB(filepath.Join(cfg.dataDir, "galene-call.db"))
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()

	app := newApp(db, cfg)
	if err := app.loadVAPID(); err != nil {
		log.Fatal(err)
	}
	go app.sweepLoop()

	log.Printf("backend listening on %s", cfg.addr)
	log.Fatal(http.ListenAndServe(cfg.addr, app.Handler()))
}
