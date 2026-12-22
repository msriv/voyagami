package facts

import "testing"

func TestUnknownNumber(t *testing.T) {
	source := "Shot down on 27 December 1972. Đền xây từ thế kỷ XI, cao 1.500 m."
	for text, want := range map[string]string{
		"It fell in 1972.": "", "An 11th century shrine, 1,500 m up": "", "No numbers": "",
		"It fell in 1973.": "1973", "A 12th century shrine": "12",
	} {
		if got := UnknownNumber(text, source); got != want {
			t.Errorf("%q: %q, want %q", text, got, want)
		}
	}
}
