package model

import (
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// Post limits.
const (
	MaxPostText            = 2000
	MaxPostPlace           = 80
	MaxPostPhotos          = 4
	MaxPostPhotoSize int64 = 8 << 20

	// PostRulesVersion is the version of the posting rules a person must have
	// accepted. Raise it when the rules in the app change.
	PostRulesVersion = 1

	// ReportsToHide is how many different people must report a post before it
	// is hidden from everyone until someone looks at it.
	ReportsToHide = 3
)

// PostStatus is where a post is in its life.
type PostStatus string

// A post starts as a draft that nobody can see. It goes live only after its
// text and photos passed the check. Enough reports hide it.
const (
	PostDraft  PostStatus = "draft"
	PostLive   PostStatus = "live"
	PostHidden PostStatus = "hidden"
)

// ReportReasons are why a person may report a post.
var ReportReasons = []string{"nudity", "violence", "hate", "spam", "private", "other"}

// Post is a travel log shared with everyone who uses the app. It holds only
// what the author typed and picked for it. It has no link to a trip, so it
// cannot reveal the crew, dates, money, bookings or locations of one.
type Post struct {
	ID           string
	AuthorUID    string
	AuthorName   string // a copy from when it was shared, because it is checked with the post
	Text         string
	Place        string
	PhotoIDs     []string
	Status       PostStatus
	RulesVersion int
	Reports      int
	CreatedAt    time.Time
	PublishedAt  time.Time
}

// MediaPrefix is where all of a post's files are in the media bucket.
func (p Post) MediaPrefix() string { return "posts/" + p.ID + "/" }

// Upload is where the phone puts a photo. Nobody is ever given a link to read it.
func (p Post) Upload(photoID string) string { return p.MediaPrefix() + "uploads/" + photoID }

// Photo is the cleaned copy that was checked and is shown.
func (p Post) Photo(photoID string) string { return p.MediaPrefix() + photoID + ".jpg" }

// Validate checks a Post before it is stored.
func (p Post) Validate() error {
	var pr problems
	if p.ID == "" || p.AuthorUID == "" {
		pr.addf("id and author are required")
	}
	if strings.TrimSpace(p.Text) == "" && len(p.PhotoIDs) == 0 {
		pr.addf("text or a photo is required")
	}
	if utf8.RuneCountInString(p.Text) > MaxPostText {
		pr.addf("text must be at most %d characters", MaxPostText)
	}
	if utf8.RuneCountInString(p.Place) > MaxPostPlace {
		pr.addf("place must be at most %d characters", MaxPostPlace)
	}
	if len(p.PhotoIDs) > MaxPostPhotos {
		pr.addf("at most %d photos", MaxPostPhotos)
	}
	if p.RulesVersion != PostRulesVersion {
		pr.addf("the current posting rules must be accepted")
	}
	return pr.err()
}

// ValidReportReason reports whether r is one of ReportReasons.
func ValidReportReason(r string) bool { return slices.Contains(ReportReasons, r) }

// BlockedPerson is someone a person blocked on the feed.
type BlockedPerson struct {
	UID  string
	Name string
}

// FeedHidden is what one person must not see on the feed: posts they reported,
// and posts by anyone they blocked or who blocked them.
type FeedHidden struct {
	Posts   map[string]bool
	Authors map[string]bool
}
