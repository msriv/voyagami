package recapvideo

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/recap"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

func trip() story {
	return story{
		trip: model.Trip{ID: "t1", Title: "Hanoi & Ha Long Bay", Dates: model.TripDates{Start: "2027-01-22", End: "2027-01-24"}},
		stops: []model.Stop{
			{Date: "2027-01-22", Place: model.PlaceRef{Name: "Old Quarter walk"}},
			{Date: "2027-01-23", Place: model.PlaceRef{Name: "Temple of Literature", PlaceID: "p1"}},
			{Date: "2027-01-23", Place: model.PlaceRef{Name: "Train Street café"}},
			{Date: "2027-01-24", Place: model.PlaceRef{Name: "Water puppets"}},
		},
		entries: []model.JournalEntry{
			{Date: "2027-01-24", AuthorUID: "u1", Title: "Puppets on water", Text: "Best hour of the trip.", PhotoIDs: []string{"a", "b"}},
		},
		photos: map[string]placePhoto{"p1": {object: "place-photos/1.jpg", credit: "Photo: Someone, CC BY 4.0"}},
		facts:  recap.Result{Days: 3, Stops: 4, Crew: 1},
	}
}

func TestScenesTellTheTripInOrder(t *testing.T) {
	var got []string
	for _, s := range scenes(trip(), -1) {
		got = append(got, s.label+"|"+s.title+"|"+s.photo)
	}
	want := []string{
		"22 Jan to 24 Jan 2027|Hanoi & Ha Long Bay|place-photos/1.jpg",
		"Day 1 · 22 Jan|Old Quarter walk|",
		"Day 2 · 23 Jan|Temple of Literature|place-photos/1.jpg",
		"Day 3 · 24 Jan|Puppets on water|trips/t1/journal/u1/2027-01-24/a.jpg",
		"Day 3 · 24 Jan||trips/t1/journal/u1/2027-01-24/b.jpg",
		"In numbers|3 days\n4 stops\n1 traveller|",
		"|Until the next one.|",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("got\n%s", strings.Join(got, "\n"))
	}
}

func TestScenesFitThePlan(t *testing.T) {
	s := trip()
	for range 90 {
		s.entries[0].PhotoIDs = append(s.entries[0].PhotoIDs, "x")
	}
	if n := len(scenes(s, 30)); n != 10 {
		t.Errorf("free: %d scenes, want 10 of 3 seconds", n)
	}
	if n := len(scenes(s, -1)); n != maxScenes {
		t.Errorf("plus: %d scenes, want %d", n, maxScenes)
	}
	fitted := scenes(s, 30)
	if fitted[1].title != "Old Quarter walk" || !strings.HasSuffix(fitted[7].photo, "x.jpg") {
		t.Errorf("the first and the last moment stay: %+v", fitted)
	}
}

type memBucket map[string][]byte

func (m memBucket) Read(_ context.Context, o string, _ int64) ([]byte, error) {
	if b, ok := m[o]; ok {
		return b, nil
	}
	return nil, repo.ErrNotFound
}
func (m memBucket) Put(_ context.Context, o, _ string, b []byte) error { m[o] = b; return nil }
func (m memBucket) DownloadURL(o, _ string, _ time.Time) (string, error) {
	return "https://x.test/" + o, nil
}

type oneTrip struct {
	repo.Trips
	s story
}

func (o oneTrip) Get(context.Context, string) (model.Trip, error) { return o.s.trip, nil }

type tripStops struct {
	repo.Stops
	s story
}

func (o tripStops) List(context.Context, string) ([]model.Stop, error) { return o.s.stops, nil }

type tripJournal struct {
	repo.Journal
	s story
}

func (o tripJournal) List(context.Context, string) ([]model.JournalEntry, error) {
	return append(o.s.entries, model.JournalEntry{Date: "2027-01-23", Visibility: model.VisibilityPrivate, Title: "Secret", Text: "Mine"}), nil
}

type noCatalog struct{}

func (noCatalog) Places(context.Context, []string) ([]model.CatalogPlace, error) {
	return []model.CatalogPlace{{ID: "p1", Photos: []model.PlacePhoto{{URL: "https://api.test/v1/photos/1.jpg", Attribution: "Someone", Licence: "CC BY 4.0"}}}}, nil
}

// Makes a real video where ffmpeg is installed. RECAP_OUT keeps it for a look.
func TestRenderMakesAVideo(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("no ffmpeg here")
	}
	pic := image.NewRGBA(image.Rect(0, 0, 900, 600))
	draw.Draw(pic, pic.Bounds(), image.NewUniform(color.RGBA{90, 150, 110, 255}), image.Point{}, draw.Src)
	var jpg bytes.Buffer
	_ = jpeg.Encode(&jpg, pic, nil)
	photo := jpg.Bytes()
	if p := os.Getenv("RECAP_PHOTO"); p != "" {
		if photo, err = os.ReadFile(p); err != nil { //nolint:gosec // a test's own argument
			t.Fatal(err)
		}
	}
	s := trip()
	media := memBucket{"place-photos/1.jpg": photo, "trips/t1/journal/u1/2027-01-24/a.jpg": photo}
	f := Film{Trips: oneTrip{s: s}, Stops: tripStops{s: s}, Journal: tripJournal{s: s}, Catalog: noCatalog{}, Media: media, FFmpeg: ffmpeg}

	st, err := f.story(context.Background(), "t1")
	if err != nil || len(st.entries) != 1 || st.photos["p1"].credit != "Photo: Someone, CC BY 4.0" {
		t.Fatalf("a private page must stay out: %+v %v", st, err)
	}
	last := 0
	object, err := f.Render(context.Background(), model.RecapVideo{ID: "j1", TripID: "t1", MaxSeconds: 30, Watermark: true}, func(p int) { last = p })
	if err != nil {
		t.Fatal(err)
	}
	if object != "trips/t1/recap/j1.mp4" || last != 95 || !bytes.Contains(media[object][:64], []byte("ftyp")) {
		t.Fatalf("object %s, progress %d", object, last)
	}
	if out := os.Getenv("RECAP_OUT"); out != "" {
		_ = os.WriteFile(out, media[object], 0o600)
	}
}
