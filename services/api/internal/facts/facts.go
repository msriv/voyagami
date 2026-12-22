// Package facts catches made-up numbers in text a model wrote from a source.
package facts

import (
	"regexp"
	"slices"
	"strconv"
	"strings"
)

var (
	number = regexp.MustCompile(`\d+(?:[.,]\d+)*`)
	// century is a century in text, and year a year in a source. Three digits are
	// a year only after a word or sign that dates have, since "500 statues" is not one.
	century = regexp.MustCompile(`(\d+)(?:st|nd|rd|th)[ -]century`)
	year    = regexp.MustCompile(`\b(1\d{3}|20\d\d)\b|(?:\b(?:[Ii]n|[Nn]ăm|[Ff]rom|[Ss]ince|[Uu]ntil)\s|[(–-])([1-9]\d\d)\b`)
	bare    = strings.NewReplacer(".", "", ",", "")
	// romans are the centuries as Vietnamese and French write them; the index is the number.
	romans = strings.Fields("- I II III IV V VI VII VIII IX X XI XII XIII XIV XV XVI XVII XVIII XIX XX XXI")
)

// UnknownNumber returns the first number, year or century in text that source
// does not hold, or "". Made-up history nearly always carries one.
func UnknownNumber(text, source string) string {
	known := map[string]bool{}
	for _, n := range number.FindAllString(source, -1) {
		known[bare.Replace(n)] = true
	}
	words := strings.FieldsFunc(source, func(c rune) bool { return !strings.ContainsRune("IVX", c) })
	for i, r := range romans {
		if slices.Contains(words, r) {
			known[strconv.Itoa(i)] = true
		}
	}
	// A source that gives the year 968 also says "10th century".
	centuries := map[string]bool{}
	for _, y := range year.FindAllStringSubmatch(source, -1) {
		n, _ := strconv.Atoi(y[1] + y[2])
		centuries[strconv.Itoa((n+99)/100)] = true
	}
	text = century.ReplaceAllStringFunc(text, func(m string) string {
		if centuries[century.FindStringSubmatch(m)[1]] {
			return ""
		}
		return m
	})
	for _, n := range number.FindAllString(text, -1) {
		if !known[bare.Replace(n)] {
			return n
		}
	}
	return ""
}
