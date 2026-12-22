package together

import (
	"cmp"
	"encoding/xml"
	"errors"
	"io"
	"maps"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/msriv/voyagami/services/api/internal/bestorder"
)

// article is what the build uses of a Wikivoyage article.
type article struct {
	title    string
	kind     string // "city", "park", "region", "country" or "" for the rest
	parent   string
	links    []string // articles it links to, once each
	next     map[string]bool
	inside   []string // what a region or country lists as its places
	lat, lng float64
	length   int
}

var (
	// status is the template that says what an article is about and how good it is.
	status  = regexp.MustCompile(`(?i)\{\{\s*(?:stub|outline|usable|guide|star)(city|park|region|country|district)\s*[|}]`)
	partOf  = regexp.MustCompile(`(?i)\{\{\s*IsPartOf\s*\|\s*([^}|]+)`)
	geo     = regexp.MustCompile(`(?i)\{\{\s*geo\s*\|\s*(-?[\d.]+)\s*\|\s*(-?[\d.]+)`)
	section = regexp.MustCompile(`(?m)^==([^=\n]+)==[ \t]*$`)
	inside  = regexp.MustCompile(`(?i)^(cities|towns|villages|islands|other destinations)`)
	// link leaves out files and other wikis, whose links hold a colon.
	link    = regexp.MustCompile(`\[\[([^\]|#:\[]+)(?:[|#][^\]]*)?\]\]`)
	comment = regexp.MustCompile(`(?s)<!--.*?-->`)
	// routes are the towns along a road or railway, which nobody has to like.
	routes  = regexp.MustCompile(`(?is)\{\{\s*routebox.*?\n\}\}`)
	getting = regexp.MustCompile(`(?i)^get (in|around|out|there|away)`)
)

// clean is the title a link points to. "Tokyo/Shibuya" is a part of Tokyo.
func clean(t string) string {
	t, _, _ = strings.Cut(strings.ReplaceAll(t, "_", " "), "/")
	t = strings.Join(strings.Fields(t), " ")
	if t == "" {
		return ""
	}
	r := []rune(t)
	return strings.ToUpper(string(r[:1])) + string(r[1:])
}

func parse(title, text string) article {
	text = routes.ReplaceAllString(comment.ReplaceAllString(text, ""), "")
	a := article{title: title, length: len(text), next: map[string]bool{}}
	if m := status.FindStringSubmatch(text); m != nil {
		a.kind = strings.ToLower(m[1])
	}
	if m := partOf.FindStringSubmatch(text); m != nil {
		a.parent = clean(m[1])
	}
	if m := geo.FindStringSubmatch(text); m != nil {
		a.lat, _ = strconv.ParseFloat(m[1], 64)
		a.lng, _ = strconv.ParseFloat(m[2], 64)
	}
	seen := map[string]bool{}
	collect := func(part string) {
		for _, m := range link.FindAllStringSubmatch(part, -1) {
			if t := clean(m[1]); t != "" && !seen[t] {
				seen[t] = true
				a.links = append(a.links, t)
			}
		}
	}
	heads := section.FindAllStringSubmatchIndex(text, -1)
	if len(heads) == 0 {
		collect(text)
	} else {
		collect(text[:heads[0][0]])
	}
	for i, h := range heads {
		end := len(text)
		if i+1 < len(heads) {
			end = heads[i+1][0]
		}
		name, body := strings.TrimSpace(text[h[2]:h[3]]), text[h[1]:end]
		if !getting.MatchString(name) { // that is about trains and roads
			collect(body)
		}
		if strings.EqualFold(name, "go next") {
			for _, m := range link.FindAllStringSubmatch(body, -1) {
				a.next[clean(m[1])] = true
			}
		}
		if inside.MatchString(name) {
			for line := range strings.Lines(body) {
				// Later links are in the item's description.
				if m := link.FindStringSubmatch(line); m != nil && strings.HasPrefix(strings.TrimSpace(line), "*") {
					a.inside = append(a.inside, clean(m[1]))
				}
			}
		}
	}
	return a
}

// readDump reads the articles and redirects of a pages-articles dump.
func readDump(r io.Reader) (map[string]article, map[string]string, error) {
	articles, redirects := map[string]article{}, map[string]string{}
	d := xml.NewDecoder(r)
	for {
		tok, err := d.Token()
		if errors.Is(err, io.EOF) {
			return articles, redirects, nil
		}
		if err != nil {
			return nil, nil, err
		}
		start, ok := tok.(xml.StartElement)
		if !ok || start.Name.Local != "page" {
			continue
		}
		var p struct {
			Title    string `xml:"title"`
			NS       int    `xml:"ns"`
			Redirect *struct {
				Title string `xml:"title,attr"`
			} `xml:"redirect"`
			Text string `xml:"revision>text"`
		}
		if err := d.DecodeElement(&p, &start); err != nil {
			return nil, nil, err
		}
		if p.NS != 0 {
			continue
		}
		if p.Redirect != nil {
			redirects[p.Title] = clean(p.Redirect.Title)
			continue
		}
		articles[p.Title] = parse(p.Title, p.Text)
	}
}

const (
	perPlace = 12
	enough   = 6 // with fewer in the country, places across the border fill up
)

// Build works out which places go together: those that the same articles speak
// of, above all when one of the two says to go to the other next.
// countryOf says which country an article is about, and also names regions that
// people travel to as a whole.
func Build(r io.Reader, countryOf func(title string) string, also []string) (*Data, error) {
	articles, redirects, err := readDump(r)
	if err != nil {
		return nil, err
	}
	resolve := func(t string) string {
		if to, ok := redirects[t]; ok {
			return to
		}
		return t
	}
	country := map[string]string{}
	for t := range articles {
		for at, hops := t, 0; at != "" && hops < 12; hops++ {
			if c := countryOf(at); c != "" {
				country[t] = c
				break
			}
			at = resolve(articles[at].parent)
		}
	}
	listed := map[string]bool{}
	for _, t := range also {
		listed[resolve(t)] = true
	}
	// What a country names as its best known places, regions such as Bali too.
	for _, a := range articles {
		if countryOf(a.title) != "" {
			for _, t := range a.inside {
				listed[resolve(t)] = true
			}
		}
	}
	// A place somebody can sleep at or walk around in, with a position.
	goodFor := func(t string) bool {
		a := articles[t]
		return !strings.Contains(t, "/") && (a.lat != 0 || a.lng != 0) && country[t] != "" && (countryOf(t) == "" || len(a.inside) == 0) && (a.kind == "city" || a.kind == "park" || (a.kind == "region" && listed[t]))
	}
	known := func(t string) float64 {
		if listed[t] {
			return 2
		}
		return 1
	}
	popular := map[string]float64{}
	both := map[string]map[string]float64{}
	for _, a := range articles {
		var spots []string
		self := clean(a.title)
		for _, l := range append(a.links, self) {
			if l = resolve(l); (goodFor(l) || countryOf(l) != "") && !slices.Contains(spots, l) {
				spots = append(spots, l)
			}
		}
		// A long list says less about any two of its places.
		w := 1 / math.Log(2+float64(len(spots)))
		for _, x := range spots {
			popular[x] += w * known(x)
			if len(spots) > 300 {
				continue
			}
			m := both[x]
			if m == nil {
				m = map[string]float64{}
				both[x] = m
			}
			for _, y := range spots {
				if x != y {
					m[y] += w * known(y)
				}
			}
		}
	}
	says := func(x, y string) bool { // x says to go to y next
		for t := range articles[x].next {
			if resolve(t) == y {
				return true
			}
		}
		return false
	}
	under := map[string][]string{}
	above := func(t string) (out []string) {
		for at := resolve(articles[t].parent); at != "" && len(out) < 12; at = resolve(articles[at].parent) {
			out = append(out, at)
		}
		return out
	}
	for t := range articles {
		if goodFor(t) {
			for _, up := range above(t) {
				under[up] = append(under[up], t)
			}
		}
	}
	top := func(ts []string, score func(string) float64) []string {
		out := slices.Clone(ts)
		slices.SortFunc(out, func(a, b string) int { return cmp.Or(cmp.Compare(score(b), score(a)), cmp.Compare(a, b)) })
		return out
	}
	byName := func(t string) float64 { return popular[t] }

	nodes := map[string]*Node{}
	with := map[string][]string{}
	for t, a := range articles {
		isCountry := countryOf(t) != ""
		if country[t] == "" || (!goodFor(t) && !isCountry && a.kind != "region") {
			continue
		}
		n := &Node{Title: t, Country: country[t], Lat: a.lat, Lng: a.lng, IsCountry: isCountry}
		up := above(t)
		add := func(ts []string, home bool) {
			for _, x := range ts {
				if len(with[t]) < perPlace && x != t && (country[x] == n.Country) == home && !slices.Contains(with[t], x) && !slices.Contains(up, x) {
					with[t] = append(with[t], x)
				}
			}
		}
		if isCountry || a.kind == "region" {
			add(top(under[t], byName), true)
		}
		m := both[t]
		var near []string
		for x := range m {
			if goodFor(x) {
				near = append(near, x)
			}
		}
		score := func(x string) float64 {
			s := m[x]
			if says(t, x) {
				s *= 2
			}
			if says(x, t) {
				s *= 1.5
			}
			return s
		}
		add(top(near, score), true)
		if !isCountry && len(with[t]) < perPlace && len(up) > 0 {
			add(top(under[up[0]], byName), true)
		}
		if len(with[t]) < enough { // a city state, say, whose visitors cross a border next
			add(top(near, func(x string) float64 {
				return score(x) / (1 + bestorder.DistanceKm(bestorder.Point{Lat: a.lat, Lng: a.lng}, bestorder.Point{Lat: articles[x].lat, Lng: articles[x].lng})/300)
			}), false)
		}
		nodes[t] = n
	}
	titles := slices.Sorted(maps.Keys(nodes))
	at := map[string]int{}
	for i, t := range titles {
		at[t] = i
	}
	d := &Data{Places: make([]Node, len(titles))}
	for i, t := range titles {
		for _, x := range with[t] {
			if j, ok := at[x]; ok {
				nodes[t].With = append(nodes[t].With, j)
			}
		}
		d.Places[i] = *nodes[t]
	}
	for _, from := range slices.Sorted(maps.Keys(redirects)) {
		if i, ok := at[redirects[from]]; ok && !strings.Contains(from, "/") {
			d.Places[i].Aliases = append(d.Places[i].Aliases, from)
		}
	}
	return d, nil
}
