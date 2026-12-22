package recapvideo

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/image/font"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"

	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/placesimport"
	"github.com/msriv/voyagami/services/api/internal/recap"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// The app's own fonts, under the SIL Open Font License (see fonts/).
//
//go:embed fonts/*.ttf
var fontFiles embed.FS

const (
	width, height = 720, 1280
	fps           = 30
	margin        = 48
	maxPhotoBytes = 20 << 20
	linkTTL       = time.Hour
)

var (
	indigo = color.RGBA{0x2D, 0x3E, 0x8C, 0xFF}
	gold   = color.RGBA{0xFF, 0xE2, 0x7A, 0xFF}
	white  = color.RGBA{0xFF, 0xFF, 0xFF, 0xFF}
)

// Bucket keeps the photos and the finished videos. media.Bucket implements it.
type Bucket interface {
	Read(ctx context.Context, object string, maxSize int64) ([]byte, error)
	Put(ctx context.Context, object, contentType string, data []byte) error
	DownloadURL(object, filename string, expires time.Time) (string, error)
}

// Film makes the video with ffmpeg: one still per scene with a slow zoom and
// the words drawn on top, then all of them in a row. It has no sound, because
// music needs a licence.
type Film struct {
	Trips   repo.Trips
	Stops   repo.Stops
	Journal repo.Journal
	Catalog interface {
		Places(ctx context.Context, ids []string) ([]model.CatalogPlace, error)
	}
	Media  Bucket
	FFmpeg string // the program's path
}

// URL answers a link that works for an hour.
func (f Film) URL(_ context.Context, object string) (string, error) {
	return f.Media.DownloadURL(object, "voyagami-trip.mp4", time.Now().Add(linkTTL))
}

// Render makes the job's video and stores it with the trip's other files, so
// deleting the trip deletes it too.
func (f Film) Render(ctx context.Context, job model.RecapVideo, progress func(int)) (string, error) {
	s, err := f.story(ctx, job.TripID)
	if err != nil {
		return "", err
	}
	dir, err := os.MkdirTemp("", "recap")
	if err != nil {
		return "", err
	}
	defer func() { _ = os.RemoveAll(dir) }()

	list := scenes(s, job.MaxSeconds)
	var parts strings.Builder
	for i, sc := range list {
		part := fmt.Sprintf("%03d.mp4", i)
		if err := f.scene(ctx, dir, part, sc, job.Watermark); err != nil {
			return "", fmt.Errorf("scene %d of %d: %w", i+1, len(list), err)
		}
		fmt.Fprintf(&parts, "file '%s'\n", part)
		progress(95 * (i + 1) / len(list))
	}
	if err := os.WriteFile(filepath.Join(dir, "parts.txt"), []byte(parts.String()), 0o600); err != nil {
		return "", err
	}
	if err := f.run(ctx, dir, "-f", "concat", "-i", "parts.txt", "-c", "copy", "-movflags", "+faststart", "all.mp4"); err != nil {
		return "", err
	}
	data, err := os.ReadFile(filepath.Join(dir, "all.mp4")) //nolint:gosec // our own folder
	if err != nil {
		return "", err
	}
	object := "trips/" + job.TripID + "/recap/" + job.ID + ".mp4"
	return object, f.Media.Put(ctx, object, "video/mp4", data)
}

// story loads the trip. Private journal pages stay out, whoever asked, because
// the video is made to be shared.
func (f Film) story(ctx context.Context, tripID string) (story, error) {
	s := story{photos: map[string]placePhoto{}}
	var err error
	if s.trip, err = f.Trips.Get(ctx, tripID); err != nil {
		return s, err
	}
	if s.stops, err = f.Stops.List(ctx, tripID); err != nil {
		return s, err
	}
	all, err := f.Journal.List(ctx, tripID)
	if err != nil {
		return s, err
	}
	for _, e := range all {
		if e.Visibility != model.VisibilityPrivate {
			s.entries = append(s.entries, e)
		}
	}
	s.facts = recap.Build(recap.Input{Trip: s.trip, Stops: s.stops, Entries: s.entries})
	var ids []string
	for _, st := range s.stops {
		if st.Place.PlaceID != "" {
			ids = append(ids, st.Place.PlaceID)
		}
	}
	if len(ids) == 0 {
		return s, nil
	}
	places, err := f.Catalog.Places(ctx, ids)
	if err != nil {
		return s, err
	}
	for _, p := range places {
		if len(p.Photos) > 0 {
			ph := p.Photos[0]
			s.photos[p.ID] = placePhoto{
				object: placesimport.PhotoPrefix + ph.URL[strings.LastIndex(ph.URL, "/")+1:],
				credit: "Photo: " + ph.Attribution + ", " + ph.Licence,
			}
		}
	}
	return s, nil
}

// scene writes one part of the video.
func (f Film) scene(ctx context.Context, dir, part string, sc scene, watermark bool) error {
	ground := "ground.png"
	if sc.photo != "" {
		data, err := f.Media.Read(ctx, sc.photo, maxPhotoBytes)
		switch {
		case errors.Is(err, repo.ErrNotFound): // the entry changed since; the words still work on a plain card
			sc.photo, sc.credit = "", ""
		case err != nil:
			return err
		default:
			ground = "ground.jpg"
			if err := os.WriteFile(filepath.Join(dir, ground), data, 0o600); err != nil {
				return err
			}
		}
	}
	if sc.photo == "" {
		plain := image.NewRGBA(image.Rect(0, 0, width/8, height/8))
		draw.Draw(plain, plain.Bounds(), image.NewUniform(indigo), image.Point{}, draw.Src)
		if err := writePNG(filepath.Join(dir, ground), plain); err != nil {
			return err
		}
	}
	words, err := overlay(sc, watermark)
	if err != nil {
		return err
	}
	if err := writePNG(filepath.Join(dir, "words.png"), words); err != nil {
		return err
	}
	const frames = sceneSeconds * fps
	// The photo is zoomed at twice the size, or the slow move shakes.
	filter := fmt.Sprintf("[0:v]scale=%[1]d:%[2]d:force_original_aspect_ratio=increase,crop=%[1]d:%[2]d,"+
		"zoompan=z='1+0.07*on/%[3]d':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=%[3]d:s=%[4]dx%[5]d:fps=%[6]d[p];"+
		"[p][1:v]overlay,fade=t=in:d=0.25,fade=t=out:st=%[7]g:d=0.25,format=yuv420p[v]",
		2*width, 2*height, frames, width, height, fps, sceneSeconds-0.25)
	return f.run(ctx, dir, "-i", ground, "-i", "words.png", "-filter_complex", filter, "-map", "[v]",
		"-frames:v", fmt.Sprint(frames), "-r", fmt.Sprint(fps), "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", part)
}

// run calls ffmpeg inside dir. The error carries the end of what it said.
func (f Film) run(ctx context.Context, dir string, args ...string) error {
	cmd := exec.CommandContext(ctx, f.FFmpeg, append([]string{"-y", "-loglevel", "error", "-nostdin"}, args...)...) //nolint:gosec // our own arguments; people's words go in as pictures
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("ffmpeg: %w: %s", err, out[max(0, len(out)-400):])
	}
	return nil
}

func writePNG(path string, img image.Image) error {
	file, err := os.Create(path) //nolint:gosec // our own folder
	if err != nil {
		return err
	}
	if err := png.Encode(file, img); err != nil {
		_ = file.Close()
		return err
	}
	return file.Close()
}

// overlay draws a scene's words on a clear picture: from the bottom up over a
// photo, where a shade keeps them readable, and in the middle of a plain card.
func overlay(sc scene, watermark bool) (image.Image, error) {
	title, err := face("title", 58)
	if err != nil {
		return nil, err
	}
	small, err := face("body", 26)
	if err != nil {
		return nil, err
	}
	body, err := face("body", 32)
	if err != nil {
		return nil, err
	}
	tiny, err := face("body", 17)
	if err != nil {
		return nil, err
	}
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	type line struct {
		face  font.Face
		ink   color.Color
		text  string
		pitch int
	}
	var lines []line
	add := func(f font.Face, ink color.Color, text string, pitch, most int) {
		for _, l := range wrap(f, text, width-2*margin, most) {
			lines = append(lines, line{f, ink, l, pitch})
		}
	}
	add(small, gold, strings.ToUpper(sc.label), 44, 1)
	add(title, white, sc.title, 66, 5)
	add(body, white, sc.text, 44, 6)
	total := 0
	for _, l := range lines {
		total += l.pitch
	}
	y := height - 110 - total
	if sc.photo == "" {
		y = (height - total) / 2
	} else if total > 0 {
		shade(img, max(0, y-160))
	}
	for _, l := range lines {
		y += l.pitch
		write(img, l.face, l.ink, l.text, margin, y-l.pitch/4)
	}
	if sc.credit != "" {
		for _, l := range wrap(tiny, sc.credit, width-2*margin, 1) {
			write(img, tiny, color.RGBA{0xD0, 0xD0, 0xD0, 0xFF}, l, margin, height-40)
		}
	}
	if watermark {
		const mark = "made with voyagami"
		w := font.MeasureString(small, mark).Ceil()
		write(img, small, color.RGBA{0, 0, 0, 0x80}, mark, width-margin-w+2, 82)
		write(img, small, white, mark, width-margin-w, 80)
	}
	return img, nil
}

// shade darkens the picture from the line `from` down.
func shade(img *image.RGBA, from int) {
	for y := from; y < height; y++ {
		a := min(200, 230*(y-from)/max(1, (height-from)*2/3))
		draw.Draw(img, image.Rect(0, y, width, y+1), image.NewUniform(color.RGBA{0, 0, 0, uint8(a)}), image.Point{}, draw.Src) //nolint:gosec // at most 200
	}
}

func write(img draw.Image, f font.Face, ink color.Color, text string, x, y int) {
	d := font.Drawer{Dst: img, Src: image.NewUniform(ink), Face: f, Dot: fixed.P(x, y)}
	d.DrawString(text)
}

// wrap breaks text into at most `most` lines that fit; what is left ends in "…".
func wrap(f font.Face, text string, room, most int) []string {
	var out []string
	for _, para := range strings.Split(text, "\n") {
		cur := ""
		for _, word := range strings.Fields(para) {
			next := strings.TrimSpace(cur + " " + word)
			if cur != "" && font.MeasureString(f, next).Ceil() > room {
				out = append(out, cur)
				next = word
			}
			cur = next
		}
		if cur != "" {
			out = append(out, cur)
		}
	}
	if len(out) > most {
		out = out[:most]
		out[most-1] += "…"
	}
	for i, l := range out { // a long word, or the "…", can still stick out
		r := []rune(l)
		for len(r) > 1 && font.MeasureString(f, string(r)).Ceil() > room {
			r = append(r[:len(r)-2], '…')
		}
		out[i] = string(r)
	}
	return out
}

func face(name string, size float64) (font.Face, error) {
	data, err := fontFiles.ReadFile("fonts/" + name + ".ttf")
	if err != nil {
		return nil, err
	}
	parsed, err := opentype.Parse(data)
	if err != nil {
		return nil, err
	}
	return opentype.NewFace(parsed, &opentype.FaceOptions{Size: size, DPI: 72, Hinting: font.HintingNone})
}
