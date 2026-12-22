// Package fold turns text into plain words for matching names.
package fold

import (
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// Words splits text into lower-case words without accents, so "pho" matches "Phở".
func Words(s string) []string {
	s = strings.NewReplacer("đ", "d", "Đ", "d").Replace(s)
	s = strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Mn, r) {
			return -1
		}
		return unicode.ToLower(r)
	}, norm.NFD.String(s))
	return strings.FieldsFunc(s, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
}

// Same reports whether two names are written alike apart from accents, case and punctuation.
func Same(a, b string) bool { return strings.Join(Words(a), " ") == strings.Join(Words(b), " ") }
