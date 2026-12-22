// Package facts catches made-up numbers in text a model wrote from a source.
package facts

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
)

var (
	number = regexp.MustCompile(`\d+(?:[.,]\d+)*`)
	bare   = strings.NewReplacer(".", "", ",", "")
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
			known[fmt.Sprint(i)] = true
		}
	}
	for _, n := range number.FindAllString(text, -1) {
		if !known[bare.Replace(n)] {
			return n
		}
	}
	return ""
}
