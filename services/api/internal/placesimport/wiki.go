package placesimport

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/fold"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/repo"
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

// itemPhotos returns the photo file and the number of Wikipedia articles of each Wikidata item.
func (im *Importer) itemPhotos(ctx context.Context, items []string) (files map[string]string, articles map[string]int, err error) {
	files, articles = map[string]string{}, map[string]int{}
	for len(items) > 0 {
		n := min(wikiBatch, len(items))
		body, err := im.post(ctx, im.Wikidata, url.Values{
			"action": {"wbgetentities"}, "format": {"json"}, "props": {"claims|sitelinks"}, "ids": {strings.Join(items[:n], "|")},
		})
		if err != nil {
			return nil, nil, fmt.Errorf("wikidata: %w", err)
		}
		var out struct {
			Entities map[string]struct {
				Claims map[string][]struct {
					Mainsnak struct {
						Datavalue struct{ Value json.RawMessage }
					}
				}
				Sitelinks map[string]json.RawMessage
			}
		}
		if err := json.Unmarshal(body, &out); err != nil {
			return nil, nil, fmt.Errorf("wikidata: %w", err)
		}
		for id, e := range out.Entities {
			articles[id] = len(e.Sitelinks)
			if p18 := e.Claims["P18"]; len(p18) > 0 {
				var file string
				if json.Unmarshal(p18[0].Mainsnak.Datavalue.Value, &file) == nil && file != "" {
					files[id] = file
				}
			}
		}
		items = items[n:]
	}
	return files, articles, nil
}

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
// that also mentions the city.
func (im *Importer) photoNamed(ctx context.Context, p model.CatalogPlace, city string) (string, error) {
	lists := []url.Values{{"list": {"geosearch"}, "gsnamespace": {"6"}, "gsradius": {"300"}, "gslimit": {"200"}, "gscoord": {fmt.Sprintf("%f|%f", p.Lat, p.Lng)}}}
	for _, n := range p.Name {
		if distinct(fold.Words(n)) {
			lists = append(lists, url.Values{"list": {"search"}, "srnamespace": {"6"}, "srlimit": {"20"}, "srprop": {""},
				"srsearch": {fmt.Sprintf(`intitle:"%s" "%s"`, strings.ReplaceAll(n, `"`, " "), city)}})
		}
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
	sum := sha256.Sum256([]byte(file))
	name := hex.EncodeToString(sum[:12]) + ".jpg"
	if err := im.copyOnce(ctx, PhotoPrefix+name, info.thumb); err != nil {
		return model.PlacePhoto{}, err
	}
	// A photo narrower than photoWidth has no width in its address and stays as it is.
	if small := strings.Replace(info.thumb, "/"+photoWidth+"px-", "/"+smallWidth+"px-", 1); small != info.thumb {
		if err := im.copyOnce(ctx, SmallPhotoPrefix+name, small); err != nil {
			return model.PlacePhoto{}, err
		}
	}
	return model.PlacePhoto{
		URL: strings.TrimSuffix(im.PhotoBase, "/") + "/v1/photos/" + name, Attribution: info.author + ", " + info.licence + ", Wikimedia Commons",
		Source: info.page, Licence: info.licence,
	}, nil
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
