package media

import (
	"bytes"
	"errors"
	"image/jpeg"
)

// maxPixels is the biggest picture accepted, about 40 megapixels.
const maxPixels = 40 << 20

// ErrBadJPEG means the bytes are not a JPEG picture we accept.
var ErrBadJPEG = errors.New("media: not a usable JPEG")

// CleanJPEG returns the picture without the data cameras and editors attach:
// EXIF (which can hold where and when it was taken), XMP, IPTC, comments, and
// anything after the picture, such as a motion photo's video. The pixels are
// not touched. Only the colour profile and the two markers decoders need stay.
//
// EXIF also holds the rotation, so the sender must have rotated the pixels.
func CleanJPEG(b []byte) ([]byte, error) {
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(b))
	if err != nil || cfg.Width < 1 || cfg.Height < 1 || cfg.Width*cfg.Height > maxPixels {
		return nil, ErrBadJPEG
	}
	out := make([]byte, 0, len(b))
	out = append(out, 0xFF, 0xD8)
	for i := 2; ; {
		for i+1 < len(b) && b[i] == 0xFF && b[i+1] == 0xFF { // fill bytes
			i++
		}
		if i+1 >= len(b) || b[i] != 0xFF {
			return nil, ErrBadJPEG
		}
		marker := b[i+1]
		if marker == 0xD9 { // end of the picture
			return append(out, 0xFF, 0xD9), nil
		}
		if i+4 > len(b) {
			return nil, ErrBadJPEG
		}
		end := i + 2 + int(b[i+2])<<8 + int(b[i+3])
		if end < i+4 || end > len(b) {
			return nil, ErrBadJPEG
		}
		if marker == 0xDA { // a scan: its header, then pixel data up to the next real marker
			for end+1 < len(b) && (b[end] != 0xFF || b[end+1] == 0 || b[end+1] >= 0xD0 && b[end+1] <= 0xD7) {
				end++
			}
		}
		if keepSegment(marker, b[i+4:min(end, i+16)]) {
			out = append(out, b[i:end]...)
		}
		i = end
	}
}

func keepSegment(marker byte, head []byte) bool {
	switch {
	case marker == 0xE0, marker == 0xEE: // JFIF, and Adobe's colour transform
		return true
	case marker == 0xE2:
		return bytes.HasPrefix(head, []byte("ICC_PROFILE\x00"))
	case marker >= 0xE0 && marker <= 0xEF, marker == 0xFE: // other app data, comments
		return false
	}
	return true
}
