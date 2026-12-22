// Command together-build works out which places people visit on the same trip,
// from a download of Wikivoyage, and finds a free photo of each.
//
//	together-build -dump enwikivoyage-latest-pages-articles.xml.bz2 -out services/api/internal/together/together.json.gz
//
// It takes about half an hour, because Wikimedia answers a few questions a minute.
package main

import (
	"compress/bzip2"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path"
	"slices"
	"strings"
	"time"

	"golang.org/x/text/language"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/places"
	"github.com/msriv/voyagami/services/api/internal/placesimport"
	"github.com/msriv/voyagami/services/api/internal/together"
)

// titles are the countries whose article is not called what x/text calls them.
var titles = map[string]string{
	"Georgia (country)": "GE", "Hong Kong": "HK", "Macau": "MO", "Rome/Vatican": "VA", "Svalbard": "SJ", "Åland": "AX", "Palestine": "PS", "Palestinian territories": "PS",
	"Republic of the Congo": "CG", "Democratic Republic of the Congo": "CD", "Côte d'Ivoire": "CI", "Czech Republic": "CZ", "Eswatini": "SZ", "North Macedonia": "MK", "Myanmar": "MM",
}

func countries() map[string]string {
	out := map[string]string{}
	for a := 'A'; a <= 'Z'; a++ {
		for b := 'A'; b <= 'Z'; b++ {
			c := string(a) + string(b)
			if r, err := language.ParseRegion(c); err == nil && r.IsCountry() && r.Canonicalize().String() == c {
				name := places.CountryName(c)
				out[name] = c
				out[strings.NewReplacer("&", "and", "St. ", "Saint ").Replace(name)] = c
			}
		}
	}
	for t, c := range titles {
		out[t] = c
	}
	return out
}

func main() {
	dump := flag.String("dump", "", "pages-articles download of the English Wikivoyage (.xml.bz2)")
	out := flag.String("out", "", "file to write")
	flag.Parse()
	if err := run(context.Background(), *dump, *out); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, dump, out string) error {
	f, err := os.Open(dump) //nolint:gosec // the caller names it
	if err != nil {
		return err
	}
	defer func() { _ = f.Close() }()
	codes := countries()
	var ours []string // regions we name as a destination, such as Goa
	for _, c := range cities.All {
		ours = append(append(ours, c.Name), c.Aliases...)
	}
	d, err := together.Build(bzip2.NewReader(f), func(t string) string { return codes[t] }, ours)
	if err != nil {
		return err
	}
	found := map[string]bool{}
	for _, p := range d.Places {
		if p.IsCountry {
			found[p.Country] = true
		}
	}
	for n, c := range codes {
		if !found[c] {
			fmt.Println("no article about", c, n)
		}
	}
	if err := addPhotos(ctx, d); err != nil {
		return err
	}
	w, err := os.Create(out) //nolint:gosec // the caller names it
	if err != nil {
		return err
	}
	return errors.Join(d.Write(w), w.Close())
}

// addPhotos finds the photo that Wikidata has of every place that is suggested somewhere.
func addPhotos(ctx context.Context, d *together.Data) error {
	suggested := map[int]bool{}
	for _, p := range d.Places {
		for _, i := range p.With {
			suggested[i] = true
		}
	}
	var titles []string
	for i := range suggested {
		titles = append(titles, d.Places[i].Title)
	}
	files := map[string]string{}
	for some := range slices.Chunk(titles, 500) {
		if err := photoFiles(ctx, some, files); err != nil {
			return err
		}
		time.Sleep(2 * time.Second)
	}
	var wanted []string
	for i := range suggested {
		if f := files[d.Places[i].Title]; f != "" {
			wanted = append(wanted, f)
		}
	}
	fmt.Println(len(d.Places), "places,", len(suggested), "suggested somewhere,", len(wanted), "with a photo to look up")
	im := placesimport.New(nil, nil, "", slog.New(slog.NewTextHandler(os.Stdout, nil)))
	im.Tries = 20
	photos, err := im.OpenPhotos(ctx, wanted)
	if err != nil {
		return err
	}
	n := 0
	for i := range suggested {
		if ph, ok := photos[files[d.Places[i].Title]]; ok {
			d.Places[i].Photo = &ph
			n++
		}
	}
	fmt.Println(n, "photos")
	return nil
}

// photoFiles asks Wikidata for the photos of what some Wikivoyage articles are about.
func photoFiles(ctx context.Context, titles []string, files map[string]string) error {
	var names strings.Builder
	for _, t := range titles {
		fmt.Fprintf(&names, "%q@en ", t)
	}
	q := `SELECT ?title ?photo WHERE { VALUES ?title { ` + names.String() + `} ?a schema:name ?title; schema:isPartOf <https://en.wikivoyage.org/>; schema:about ?i. ?i wdt:P18 ?photo }`
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://query.wikidata.org/sparql", strings.NewReader(url.Values{"query": {q}, "format": {"json"}}.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "places-import/0.1 (open data import; Go net/http)")
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := (&http.Client{Timeout: 3 * time.Minute}).Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(res.Body, 300))
		return fmt.Errorf("wikidata query: HTTP %d: %s", res.StatusCode, msg)
	}
	var got struct {
		Results struct {
			Bindings []struct{ Title, Photo struct{ Value string } }
		}
	}
	if err := json.NewDecoder(res.Body).Decode(&got); err != nil {
		return err
	}
	for _, b := range got.Results.Bindings {
		file, err := url.PathUnescape(path.Base(b.Photo.Value))
		if low := strings.ToLower(file); err == nil && files[b.Title.Value] == "" && (strings.HasSuffix(low, ".jpg") || strings.HasSuffix(low, ".jpeg")) {
			files[b.Title.Value] = file
		}
	}
	return nil
}
