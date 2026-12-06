package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
)

// galeneGroupFile is the on-disk group definition Galene reads.
// wildcard-user with permissions "present" lets every participant publish
// audio and video. The group is not listed (public false) and is not op.
type galeneGroupFile struct {
	WildcardUser *galeneUser `json:"wildcard-user,omitempty"`
	Public       bool        `json:"public"`
	MaxClients   int         `json:"max-clients,omitempty"`
}

type galeneUser struct {
	Password    galenePassword `json:"password"`
	Permissions string         `json:"permissions"`
}

type galenePassword struct {
	Type string `json:"type"`
}

func newCallGroupFile() galeneGroupFile {
	return galeneGroupFile{
		WildcardUser: &galeneUser{
			Password:    galenePassword{Type: "wildcard"},
			Permissions: "present",
		},
		Public:     false,
		MaxClients: galeneMaxClients,
	}
}

// namedPermission resolves the Galene named permission for a username.
// A wildcard user applies to every username that is not listed explicitly,
// which is how both people in a 1-to-1 call receive present.
func (g galeneGroupFile) namedPermission(username string) (string, bool) {
	if username == "" {
		return "", false
	}
	if g.WildcardUser != nil {
		return g.WildcardUser.Permissions, true
	}
	return "", false
}

// expandGalenePermission mirrors Galene's named permission sets.
// "present" includes the right to publish audio and video and does not include op.
func expandGalenePermission(name string) []string {
	switch name {
	case "op":
		return []string{"op", "present", "message", "caption", "token"}
	case "present":
		return []string{"present", "message"}
	case "message":
		return []string{"message"}
	case "observe":
		return []string{}
	case "caption":
		return []string{"caption"}
	case "admin":
		return []string{"admin"}
	default:
		return nil
	}
}

func allowsPresent(perms []string) bool {
	for _, p := range perms {
		if p == "present" || p == "op" {
			return true
		}
	}
	return false
}

func (a *App) writeGaleneGroup(group string) error {
	if strings.Contains(group, "/") || strings.Contains(group, "..") || group == "" {
		return os.ErrInvalid
	}
	if err := os.MkdirAll(a.cfg.groupsDir, 0o755); err != nil {
		return err
	}
	body, err := json.MarshalIndent(newCallGroupFile(), "", "  ")
	if err != nil {
		return err
	}
	body = append(body, '\n')
	return writeAtomic(filepath.Join(a.cfg.groupsDir, group+".json"), body)
}

func (a *App) removeGroupFile(group string) error {
	if strings.Contains(group, "/") || strings.Contains(group, "..") || group == "" {
		return os.ErrInvalid
	}
	err := os.Remove(filepath.Join(a.cfg.groupsDir, group+".json"))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

func writeAtomic(path string, data []byte) error {
	dir := filepath.Dir(path)
	f, err := os.CreateTemp(dir, ".group-*.tmp")
	if err != nil {
		return err
	}
	tmp := f.Name()
	ok := false
	defer func() {
		if !ok {
			os.Remove(tmp)
		}
	}()
	if _, err := f.Write(data); err != nil {
		f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		return err
	}
	ok = true
	return nil
}
