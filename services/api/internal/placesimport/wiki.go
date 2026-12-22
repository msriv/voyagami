package placesimport

import (
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"maps"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/fold"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
	"github.com/msriv/voyagami/services/api/internal/together"
)

const (
	wikiBatch = 50 // the most titles or items Wikimedia takes in one call
	// Two of Wikimedia's standard thumbnail widths; others are refused.
	photoWidth = "960"
	smallWidth = "330"
	maxPhoto   = 3 << 20
	// PhotoPrefix is the folder in the media bucket that the API serves openly.
	PhotoPrefix = "place-photos/"
	// SmallPhotoPrefix holds the same photos 330 px wide, for cards and rows.
	SmallPhotoPrefix = "place-photos-small/"
)

// openLicence matches the licences we may show with a credit line.
var openLicence = regexp.MustCompile(`(?i)^(cc0|cc[ -]by([ -]sa)?[ -]\d|public domain|pd\b|no restrictions)`)

type photoInfo struct{ thumb, page, author, licence string }

// item is what we use of a Wikidata item.
type item struct {
	file     string   // photo on Commons, without "File:"
	articles int      // how many Wikipedias write about it
	names    []string // folded labels
	labels   map[string]string
	lat, lng float64 // only for items found by position
}

// name is the item's English name, else its local one, else its article's title.
func (it item) name(lang, title string) string {
	return cmp.Or(it.labels["en"], it.labels[lang], title)
}

// wikipedia is the address of one language's Wikipedia.
func (im *Importer) wikipedia(lang string) string {
	return strings.Replace(im.Wikipedia, "//en.", "//"+lang+".", 1)
}

// itemsNear lists the Wikidata items around a city, with their positions.
func (im *Importer) itemsNear(ctx context.Context, c cities.City) (map[string]item, error) {
	body, err := im.post(ctx, im.Wikidata, url.Values{
		"action": {"query"}, "format": {"json"}, "formatversion": {"2"}, "list": {"geosearch"},
		"gsradius": {fmt.Sprintf("%.0f", min(c.Radius, 10000))}, "gslimit": {"500"}, "gscoord": {fmt.Sprintf("%f|%f", c.Lat, c.Lng)},
	})
	if err != nil {
		return nil, fmt.Errorf("wikidata nearby: %w", err)
	}
	var out struct {
		Query struct {
			Geosearch []struct {
				Title    string
				Lat, Lon float64
			}
		}
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, fmt.Errorf("wikidata nearby: %w", err)
	}
	items := map[string]item{}
	for _, g := range out.Query.Geosearch {
		items[g.Title] = item{lat: g.Lat, lng: g.Lon}
	}
	return items, nil
}

// describe fills in the photo, articles and names of Wikidata items, by ID.
func (im *Importer) describe(ctx context.Context, found map[string]item, lang string) error {
	items := slices.Sorted(maps.Keys(found))
	for len(items) > 0 {
		n := min(wikiBatch, len(items))
		body, err := im.post(ctx, im.Wikidata, url.Values{
			"action": {"wbgetentities"}, "format": {"json"}, "props": {"claims|sitelinks|labels"}, "languages": {"en|" + lang}, "ids": {strings.Join(items[:n], "|")},
		})
		if err != nil {
			return fmt.Errorf("wikidata: %w", err)
		}
		var out struct {
			Entities map[string]struct {
				// Each is [] and not {} when empty.
				Claims, Sitelinks, Labels json.RawMessage
			}
		}
		if err := json.Unmarshal(body, &out); err != nil {
			return fmt.Errorf("wikidata: %w", err)
		}
		for id, e := range out.Entities {
			it := found[id]
			var links map[string]json.RawMessage
			var labels map[string]struct{ Value string }
			var claims struct {
				P18 []struct {
					Mainsnak struct {
						Datavalue struct{ Value json.RawMessage }
					}
				}
			}
			// [] does not fit and leaves them empty, which is right.
			_ = json.Unmarshal(e.Claims, &claims)
			_ = json.Unmarshal(e.Sitelinks, &links)
			_ = json.Unmarshal(e.Labels, &labels)
			it.articles = len(links)
			it.labels = map[string]string{}
			for lang, l := range labels {
				it.labels[lang] = l.Value
				it.names = append(it.names, strings.Join(fold.Words(l.Value), " "))
			}
			if p18 := claims.P18; len(p18) > 0 {
				var file string
				if json.Unmarshal(p18[0].Mainsnak.Datavalue.Value, &file) == nil && file != "" {
					it.file = file
				}
			}
			found[id] = it
		}
		items = items[n:]
	}
	return nil
}

// match finds the item with one of a place's names within 300 m of it.
func match(p model.CatalogPlace, near map[string]item) string {
	best := ""
	for id, it := range near {
		if (it.lat == 0 && it.lng == 0) || !close300(p, it) {
			continue
		}
		for _, n := range p.Name {
			if slices.Contains(it.names, strings.Join(fold.Words(n), " ")) && (best == "" || it.articles > near[best].articles || (it.articles == near[best].articles && id < best)) {
				best = id
			}
		}
	}
	return best
}

func close300(p model.CatalogPlace, it item) bool { return near(p.Lat, p.Lng, it.lat, it.lng, 300) }

type renamed []struct{ From, To string }

// follow maps a title we asked for to the one the answer uses.
func follow(title string, steps ...renamed) string {
	for _, s := range steps {
		for _, r := range s {
			if r.From == title {
				title = r.To
				break
			}
		}
	}
	return title
}

// articlePhoto returns the free lead photo of an English Wikipedia article.
func (im *Importer) articlePhoto(ctx context.Context, title string) (string, error) {
	body, err := im.post(ctx, im.Wikipedia, url.Values{
		"action": {"query"}, "format": {"json"}, "formatversion": {"2"}, "redirects": {"1"},
		"prop": {"pageimages"}, "piprop": {"name"}, "pilicense": {"free"}, "titles": {title},
	})
	if err != nil {
		return "", fmt.Errorf("wikipedia: %w", err)
	}
	var out struct {
		Query struct{ Pages []struct{ Pageimage string } }
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return "", fmt.Errorf("wikipedia: %w", err)
	}
	if len(out.Query.Pages) == 0 || out.Query.Pages[0].Pageimage == "" {
		return "", fmt.Errorf("wikipedia: no free photo on %q", title)
	}
	return out.Query.Pages[0].Pageimage, nil
}

// photoInfos looks up size, author and licence of Commons files. Files that are
// not openly licensed JPEGs are left out.
func (im *Importer) photoInfos(ctx context.Context, files []string) (map[string]photoInfo, error) {
	infos := map[string]photoInfo{}
	for len(files) > 0 {
		n := min(wikiBatch, len(files))
		body, err := im.post(ctx, im.Commons, url.Values{
			"action": {"query"}, "format": {"json"}, "formatversion": {"2"}, "redirects": {"1"},
			"prop": {"imageinfo"}, "iiprop": {"url|mime|extmetadata"}, "iiurlwidth": {photoWidth},
			"iiextmetadatafilter": {"Artist|LicenseShortName"}, "titles": {"File:" + strings.Join(files[:n], "|File:")},
		})
		if err != nil {
			return nil, fmt.Errorf("commons: %w", err)
		}
		var out struct {
			Query struct {
				Normalized, Redirects renamed
				Pages                 []struct {
					Title     string
					Imageinfo []struct {
						Mime, Thumburl, Descriptionurl string
						// Extmetadata values are usually strings but can be numbers, and the whole is [] when empty.
						Extmetadata json.RawMessage
					}
				}
			}
		}
		if err := json.Unmarshal(body, &out); err != nil {
			return nil, fmt.Errorf("commons: %w", err)
		}
		byTitle := map[string]photoInfo{}
		for _, p := range out.Query.Pages {
			if len(p.Imageinfo) == 0 || p.Imageinfo[0].Mime != "image/jpeg" || p.Imageinfo[0].Thumburl == "" {
				continue
			}
			ii := p.Imageinfo[0]
			var meta map[string]struct{ Value any }
			_ = json.Unmarshal(ii.Extmetadata, &meta) // no metadata means no licence, so it is dropped below
			licence, _ := meta["LicenseShortName"].Value.(string)
			author, _ := meta["Artist"].Value.(string)
			if !openLicence.MatchString(licence) {
				continue
			}
			byTitle[p.Title] = photoInfo{thumb: ii.Thumburl, page: ii.Descriptionurl, author: plain(author), licence: licence}
		}
		for _, f := range files[:n] {
			if info, ok := byTitle[follow("File:"+f, out.Query.Normalized, out.Query.Redirects)]; ok {
				infos[f] = info
			}
		}
		files = files[n:]
	}
	return infos, nil
}

// photoNamed finds a Commons photo whose title holds a place's name, for
// places that Wikidata has no photo for: first one taken within 300 m, then one
// that also mentions the city. It costs up to two calls, so ask for few places.
func (im *Importer) photoNamed(ctx context.Context, p model.CatalogPlace, city string) (string, error) {
	lists := []url.Values{{"list": {"geosearch"}, "gsnamespace": {"6"}, "gsradius": {"300"}, "gslimit": {"200"}, "gscoord": {fmt.Sprintf("%f|%f", p.Lat, p.Lng)}}}
	if n := p.DisplayName("en"); distinct(fold.Words(n)) {
		lists = append(lists, url.Values{"list": {"search"}, "srnamespace": {"6"}, "srlimit": {"20"}, "srprop": {""},
			"srsearch": {fmt.Sprintf(`intitle:"%s" "%s"`, strings.ReplaceAll(n, `"`, " "), city)}})
	}
	if len(lists) == 1 {
		return "", nil // no name that a title could be matched on
	}
	for _, q := range lists {
		q.Set("action", "query")
		q.Set("format", "json")
		q.Set("formatversion", "2")
		body, err := im.post(ctx, im.Commons, q)
		if err != nil {
			return "", fmt.Errorf("commons by name: %w", err)
		}
		var out struct {
			Query struct{ Geosearch, Search []struct{ Title string } }
		}
		if err := json.Unmarshal(body, &out); err != nil {
			return "", fmt.Errorf("commons by name: %w", err)
		}
		for _, g := range append(out.Query.Geosearch, out.Query.Search...) { // best first
			if file, ok := strings.CutPrefix(g.Title, "File:"); ok && titleNames(file, p.Name) {
				return file, nil
			}
		}
	}
	return "", nil
}

// distinct reports whether a name says enough to match a photo's title on. A
// single short word, such as "Park", does not.
func distinct(words []string) bool {
	return len(words) > 1 || (len(words) == 1 && len(words[0]) > 6)
}

// titleNames reports whether a photo's title holds one of a place's names.
func titleNames(title string, names map[string]string) bool {
	low := strings.ToLower(title)
	if !strings.HasSuffix(low, ".jpg") && !strings.HasSuffix(low, ".jpeg") {
		return false
	}
	words := " " + strings.Join(fold.Words(title), " ") + " "
	for _, n := range names {
		if w := fold.Words(n); distinct(w) && strings.Contains(words, " "+strings.Join(w, " ")+" ") {
			return true
		}
	}
	return false
}

var htmlTag = regexp.MustCompile(`<[^>]*>`)

// plain turns an author field, which is HTML, into short plain text.
func plain(s string) string {
	s = strings.Join(strings.Fields(html.UnescapeString(htmlTag.ReplaceAllString(s, " "))), " ")
	if s == "" {
		return "Unknown author"
	}
	if utf8.RuneCountInString(s) > 60 {
		s = strings.TrimSpace(string([]rune(s)[:59])) + "…"
	}
	return s
}

// savePhoto copies a resized photo into our bucket once and returns how to show it.
func (im *Importer) savePhoto(ctx context.Context, file string, info photoInfo) (model.PlacePhoto, error) {
	name := photoName(file)
	if err := im.CopyPhoto(ctx, name, info.thumb); err != nil {
		return model.PlacePhoto{}, err
	}
	return model.PlacePhoto{
		URL: strings.TrimSuffix(im.PhotoBase, "/") + "/v1/photos/" + name, Attribution: info.author + ", " + info.licence + ", Wikimedia Commons",
		Source: info.page, Licence: info.licence,
	}, nil
}

func photoName(of string) string {
	sum := sha256.Sum256([]byte(of))
	return hex.EncodeToString(sum[:12]) + ".jpg"
}

// CopyPhoto copies a resized photo from Commons into our bucket, once, in both widths.
func (im *Importer) CopyPhoto(ctx context.Context, name, thumb string) error {
	if err := im.copyOnce(ctx, PhotoPrefix+name, thumb); err != nil {
		return err
	}
	// A photo narrower than photoWidth has no width in its address and stays as it is.
	if small := strings.Replace(thumb, "/"+photoWidth+"px-", "/"+smallWidth+"px-", 1); small != thumb {
		return im.copyOnce(ctx, SmallPhotoPrefix+name, small)
	}
	return nil
}

// OpenPhotos looks up Commons files: their resized picture there, who made
// them and the licence. Files that are not openly licensed JPEGs are left out.
func (im *Importer) OpenPhotos(ctx context.Context, files []string) (map[string]together.Photo, error) {
	infos, err := im.photoInfos(ctx, files)
	out := map[string]together.Photo{}
	for f, i := range infos {
		out[f] = together.Photo{Thumb: i.thumb, Author: i.author, Licence: i.licence}
	}
	return out, err
}

// copyOnce downloads a picture into our bucket unless it is there already.
func (im *Importer) copyOnce(ctx context.Context, object, from string) error {
	_, _, err := im.Files.Stat(ctx, object)
	if !errors.Is(err, repo.ErrNotFound) {
		return err
	}
	data, err := im.get(ctx, from)
	if err != nil {
		return fmt.Errorf("download photo: %w", err)
	}
	return im.Files.Put(ctx, object, "image/jpeg", data)
}

// cityPhoto finds and saves the photo that stands for a city.
func (im *Importer) cityPhoto(ctx context.Context, c cities.City) (model.PlacePhoto, error) {
	file, err := im.articlePhoto(ctx, c.PhotoOf)
	if err != nil {
		return model.PlacePhoto{}, err
	}
	infos, err := im.photoInfos(ctx, []string{file})
	if err != nil {
		return model.PlacePhoto{}, err
	}
	info, ok := infos[file]
	if !ok {
		return model.PlacePhoto{}, fmt.Errorf("commons: %q is not an openly licensed JPEG", file)
	}
	return im.savePhoto(ctx, file, info)
}
