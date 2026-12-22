// Package countries says which country a pin is in, from borders kept in the
// binary, so no map service is asked.
package countries

import (
	"bytes"
	"compress/gzip"
	_ "embed"
	"encoding/binary"
	"io"
	"math"
	"sync"
)

// Natural Earth 1:10m, public domain, packed by infra/scripts/build-country-borders.py.
//
//go:embed borders.bin.gz
var packed []byte

// step is how many steps the borders keep to a degree, each about 100 metres.
//
// shortcut: Vatican City is smaller than that and counts as Italy, and a pin within a few hundred
// metres of a border can land on the wrong side. Use finer borders if that ever matters.
const step = 1000

// nearKm is how far off a coast a pin still counts as that country's: a boat
// in a bay, or an island too small for the borders to have.
const nearKm = 50

type point struct{ x, y int32 }

type ring struct {
	points   []point
	min, max point
}

type country struct {
	code  string
	rings []ring
}

var all = sync.OnceValue(func() []country { return unpack(packed) })

// At is the ISO 3166-1 alpha-2 code of the country at a position, or empty
// when that is out at sea or 0,0, which stands for no pin.
func At(lat, lng float64) string {
	if (lat == 0 && lng == 0) || math.Abs(lat) > 90 || math.Abs(lng) > 180 {
		return ""
	}
	at := point{int32(math.Round(lng * step)), int32(math.Round(lat * step))}
	for _, c := range all() {
		if c.holds(at) {
			return c.code
		}
	}
	// One degree of longitude gets shorter towards the poles.
	squeeze := math.Cos(lat * math.Pi / 180)
	reach := nearKm / 111.2 * step
	best, code := reach, ""
	for _, c := range all() {
		for _, r := range c.rings {
			if float64(r.min.y)-reach > float64(at.y) || float64(r.max.y)+reach < float64(at.y) ||
				(float64(r.min.x-at.x))*squeeze > reach || (float64(at.x-r.max.x))*squeeze > reach {
				continue
			}
			for _, p := range r.points {
				if d := math.Hypot(float64(p.x-at.x)*squeeze, float64(p.y-at.y)); d < best {
					best, code = d, c.code
				}
			}
		}
	}
	return code
}

// holds counts how often a line east from the point crosses the border: odd is
// inside, also with islands and holes.
func (c country) holds(at point) bool {
	in := false
	for _, r := range c.rings {
		if at.y < r.min.y || at.y > r.max.y || at.x > r.max.x || at.x < r.min.x {
			continue
		}
		a := r.points[len(r.points)-1]
		for _, b := range r.points {
			if (a.y > at.y) != (b.y > at.y) &&
				float64(at.x) < float64(b.x-a.x)*float64(at.y-a.y)/float64(b.y-a.y)+float64(a.x) {
				in = !in
			}
			a = b
		}
	}
	return in
}

// unpack reads what the script wrote. The data ships with the binary, so a
// broken file is a mistake of ours and stops the tests.
func unpack(gz []byte) []country {
	z, err := gzip.NewReader(bytes.NewReader(gz))
	if err != nil {
		panic(err)
	}
	data, err := io.ReadAll(z)
	if err != nil {
		panic(err)
	}
	r := bytes.NewReader(data)
	count := func() int {
		n, err := binary.ReadUvarint(r)
		if err != nil {
			panic(err)
		}
		return int(n) //nolint:gosec // our own small numbers
	}
	delta := func() int32 {
		n, err := binary.ReadVarint(r)
		if err != nil {
			panic(err)
		}
		return int32(n) //nolint:gosec // our own small numbers
	}
	var out []country
	for r.Len() > 0 {
		var code [2]byte
		if _, err := io.ReadFull(r, code[:]); err != nil {
			panic(err)
		}
		c := country{code: string(code[:]), rings: make([]ring, count())}
		for i := range c.rings {
			points := make([]point, count())
			var at point
			low, high := point{math.MaxInt32, math.MaxInt32}, point{math.MinInt32, math.MinInt32}
			for j := range points {
				at.x += delta()
				at.y += delta()
				points[j] = at
				low = point{min(low.x, at.x), min(low.y, at.y)}
				high = point{max(high.x, at.x), max(high.y, at.y)}
			}
			c.rings[i] = ring{points: points, min: low, max: high}
		}
		out = append(out, c)
	}
	return out
}
