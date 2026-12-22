package model

import (
	"regexp"
	"slices"
	"time"
	"unicode/utf8"
)

// Journal visibility values.
const (
	VisibilityCrew    = "crew"
	VisibilityPrivate = "private"
)

// JournalMoods are the one-tap moods. This list is provisional until the
// journal screen is built; the screen should use whatever this says.
var JournalMoods = []string{"happy", "excited", "calm", "grateful", "tired", "meh"}

// Journal limits.
const (
	MaxJournalTitle  = 80
	MaxJournalText   = 10000
	MaxJournalStops  = 20
	MaxJournalPhotos = 6

	// MaxJournalPhotoSize is the largest photo a phone may upload.
	MaxJournalPhotoSize int64 = 8 << 20
)

// photoIDs come back from the phone and end up in an object name.
var photoID = regexp.MustCompile(`^[A-Za-z0-9-]{1,64}$`)

// JournalEntry is one person's note for one day of a trip.
type JournalEntry struct {
	Date       string
	AuthorUID  string
	Visibility string
	Title      string
	Text       string
	Mood       string
	StopIDs    []string
	PhotoIDs   []string
	CreatedAt  time.Time
	UpdatedAt  time.Time
}

// ID is the document ID: one entry per person per day.
func (e JournalEntry) ID() string { return e.Date + "_" + e.AuthorUID }

// JournalMediaPrefix is where everything one person adds to a trip's journal is kept.
func JournalMediaPrefix(tripID, uid string) string {
	return "trips/" + tripID + "/journal/" + uid + "/"
}

// MediaPrefix holds the entry's photos, uploads included.
func (e JournalEntry) MediaPrefix(tripID string) string {
	return JournalMediaPrefix(tripID, e.AuthorUID) + e.Date + "/"
}

// Upload is where the phone puts a photo. Nobody is ever given a link to read it.
func (e JournalEntry) Upload(tripID, photoID string) string {
	return e.MediaPrefix(tripID) + "uploads/" + photoID
}

// Photo is the copy without camera data that people see.
func (e JournalEntry) Photo(tripID, photoID string) string {
	return e.MediaPrefix(tripID) + photoID + ".jpg"
}

// Validate checks a JournalEntry before it is stored.
func (e JournalEntry) Validate() error {
	var p problems
	if !isDate(e.Date) {
		p.addf("date must be YYYY-MM-DD")
	}
	if e.AuthorUID == "" {
		p.addf("author is required")
	}
	if e.Visibility != VisibilityCrew && e.Visibility != VisibilityPrivate {
		p.addf("visibility must be crew or private")
	}
	if utf8.RuneCountInString(e.Title) > MaxJournalTitle {
		p.addf("title must be at most %d characters", MaxJournalTitle)
	}
	if utf8.RuneCountInString(e.Text) > MaxJournalText {
		p.addf("text must be at most %d characters", MaxJournalText)
	}
	if e.Mood != "" && !slices.Contains(JournalMoods, e.Mood) {
		p.addf("mood is not one of the offered choices")
	}
	if len(e.StopIDs) > MaxJournalStops {
		p.addf("at most %d linked stops", MaxJournalStops)
	}
	if len(e.PhotoIDs) > MaxJournalPhotos {
		p.addf("at most %d photos", MaxJournalPhotos)
	}
	for i, id := range e.PhotoIDs {
		if !photoID.MatchString(id) || slices.Contains(e.PhotoIDs[:i], id) {
			p.addf("photo IDs must come from the upload links, each once")
			break
		}
	}
	return p.err()
}
