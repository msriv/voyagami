package media

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"testing"
)

func picture(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 64, 48))
	for i := range img.Pix {
		img.Pix[i] = byte(i * 7)
	}
	img.Set(3, 3, color.White)
	var b bytes.Buffer
	if err := jpeg.Encode(&b, img, &jpeg.Options{Quality: 95}); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func segment(marker byte, body string) []byte {
	n := len(body) + 2
	return append([]byte{0xFF, marker, byte(n >> 8), byte(n)}, body...) //nolint:gosec // test segments are short
}

func TestCleanJPEG(t *testing.T) {
	plain := picture(t)
	dirty := append([]byte{}, plain[:2]...)
	dirty = append(dirty, segment(0xE1, "Exif\x00\x00GPS 21.03,105.85")...)
	dirty = append(dirty, segment(0xE2, "ICC_PROFILE\x00\x01\x01colours")...)
	dirty = append(dirty, segment(0xE2, "MPF\x00second picture")...)
	dirty = append(dirty, segment(0xED, "Photoshop caption")...)
	dirty = append(dirty, segment(0xFE, "a comment")...)
	dirty = append(dirty, plain[2:]...)
	dirty = append(dirty, "motion photo video"...)

	got, err := CleanJPEG(dirty)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range []string{"Exif", "GPS", "MPF", "Photoshop", "a comment", "motion"} {
		if bytes.Contains(got, []byte(s)) {
			t.Errorf("%q was kept", s)
		}
	}
	if !bytes.Contains(got, []byte("ICC_PROFILE")) {
		t.Error("the colour profile was dropped")
	}
	want, _ := jpeg.Decode(bytes.NewReader(plain))
	have, err := jpeg.Decode(bytes.NewReader(got))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(want.(*image.YCbCr).Y, have.(*image.YCbCr).Y) {
		t.Error("the picture changed")
	}
	if same, err := CleanJPEG(plain); err != nil || !bytes.Equal(same, plain) {
		t.Errorf("a clean picture should come back as it was: %v", err)
	}

	for name, b := range map[string][]byte{"empty": nil, "text": []byte("<html>"), "cut off": plain[:len(plain)-2], "png": []byte("\x89PNG\r\n\x1a\n")} {
		if _, err := CleanJPEG(b); !errors.Is(err, ErrBadJPEG) {
			t.Errorf("%s: %v", name, err)
		}
	}
}
