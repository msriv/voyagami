package model

import (
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// MaxBookingFileSize is the largest file a booking takes, in bytes.
const MaxBookingFileSize int64 = 20 << 20

// MaxBookingFiles is how many files one booking holds.
const MaxBookingFiles = 20

// BookingFileTypes are the content types a booking file may have.
var BookingFileTypes = []string{"application/pdf", "image/jpeg", "image/png", "image/heic", "image/webp"}

// BookingFile is a ticket, voucher or confirmation kept with a booking. The
// bytes live in the private media bucket at Object; Ready turns true once the
// upload was checked.
type BookingFile struct {
	ID          string
	BookingID   string
	Name        string
	ContentType string
	Size        int64
	Ready       bool
	CreatedBy   string
	CreatedAt   time.Time
}

// Object is where the file's bytes are stored in the media bucket.
func (f BookingFile) Object(tripID string) string {
	return "trips/" + tripID + "/bookings/" + f.BookingID + "/files/" + f.ID
}

// Validate checks a BookingFile before it is stored.
func (f BookingFile) Validate() error {
	var p problems
	if f.ID == "" || f.BookingID == "" {
		p.addf("id and bookingId are required")
	}
	if n := strings.TrimSpace(f.Name); n == "" || utf8.RuneCountInString(n) > 200 || strings.ContainsAny(n, "/\\\x00") {
		p.addf("name is required, at most 200 characters, with no slashes")
	}
	if !slices.Contains(BookingFileTypes, f.ContentType) {
		p.addf("contentType must be one of %s", strings.Join(BookingFileTypes, ", "))
	}
	if f.Size < 1 || f.Size > MaxBookingFileSize {
		p.addf("size must be between 1 byte and 20 MB")
	}
	return p.err()
}
