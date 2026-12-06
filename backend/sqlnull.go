package main

import "database/sql"

// sqlNull scans a nullable TEXT column without pulling database/sql into every file's signatures.
type sqlNull struct {
	s     string
	valid bool
}

func (n *sqlNull) Scan(src any) error {
	var ns sql.NullString
	if err := ns.Scan(src); err != nil {
		return err
	}
	n.s = ns.String
	n.valid = ns.Valid
	return nil
}

func (n sqlNull) ptr() *string {
	if !n.valid || n.s == "" {
		return nil
	}
	s := n.s
	return &s
}
