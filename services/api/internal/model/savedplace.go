package model

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"
)

// MaxSavedPlaces is how many places a trip keeps without a day.
const MaxSavedPlaces = 200

const maxSavedNote = 2000

// SavedPlace is a place kept on a trip before it has a day.
type SavedPlace struct {
	Place   PlaceRef
	Note    string
	SavedBy string
	SavedAt time.Time
}

// ID is the same for the same place, so a trip keeps it once.
func (s SavedPlace) ID() string {
	key := "p:" + s.Place.PlaceID
	if s.Place.Custom() {
		key = fmt.Sprintf("c:%s:%.4f:%.4f", strings.ToLower(s.Place.Name), s.Place.Lat, s.Place.Lng)
	}
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:12])
}

// Validate checks a SavedPlace before it is stored.
func (s SavedPlace) Validate() error {
	var p problems
	s.Place.validate(&p)
	if s.SavedBy == "" {
		p.addf("savedBy is required")
	}
	if utf8.RuneCountInString(s.Note) > maxSavedNote {
		p.addf("note must be at most %d characters", maxSavedNote)
	}
	return p.err()
}
