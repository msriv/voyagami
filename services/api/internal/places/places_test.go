package places

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
)

func TestPhotonSearch(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if q := r.URL.Query(); q.Get("q") != "lake" || q.Get("lat") != "21.0000" || q.Get("lon") != "105.0000" {
			w.WriteHeader(400)
			return
		}
		_, _ = w.Write([]byte(`{"features":[
			{"geometry":{"coordinates":[105.8542,21.0285]},"properties":{"name":"Hoan Kiem Lake","city":"Hanoi","state":"Hanoi","country":"Vietnam","osm_value":"park"}},
			{"geometry":{"coordinates":[105.85,21.03]},"properties":{"housenumber":"10","street":"Ly Quoc Su","city":"Hanoi","osm_value":"house","type":"house"}},
			{"geometry":{"coordinates":[2,2]},"properties":{"name":"Lake Street","country":"United States","osm_value":"residential","type":"street"}},
			{"geometry":{"coordinates":[1,1]},"properties":{"country":"Nowhere"}}]}`))
	}))
	defer srv.Close()
	rs, err := Photon{URL: srv.URL}.Search(context.Background(), "lake", &Near{Lat: 21, Lng: 105})
	if err != nil || len(rs) != 3 {
		t.Fatalf("got %v %v", rs, err)
	}
	if want := (Result{Name: "Hoan Kiem Lake", Address: "Hanoi, Vietnam", Lat: 21.0285, Lng: 105.8542, Category: "sights", Value: "park"}); rs[0] != want {
		t.Errorf("got %+v", rs[0])
	}
	if rs[1].Name != "10 Ly Quoc Su" || rs[1].Address != "Hanoi" {
		t.Errorf("address only: %+v", rs[1])
	}
	if rs[1].Kind != "house" || rs[2].Kind != "street" {
		t.Errorf("a house, then a street: %+v", rs)
	}
	if _, err := (Photon{URL: srv.URL}).Search(context.Background(), "other", nil); err == nil {
		t.Error("want an error when the server refuses")
	}
}

type stub struct {
	rs    []Result
	err   error
	calls int
}

func (s *stub) Search(context.Context, string, *Near) ([]Result, error) {
	s.calls++
	return s.rs, s.err
}

func TestOwnFirst(t *testing.T) {
	ctx := context.Background()
	lake := Result{Name: "Hoan Kiem Lake", Lat: 21.0285, Lng: 105.852}
	rest := &stub{rs: []Result{{Name: "hoan kiem lake", Lat: 21.0286, Lng: 105.8521}, {Name: "Hoan Kiem Lake", Lat: 10, Lng: 106}}}
	rs, err := OwnFirst{&stub{rs: []Result{lake}}, rest}.Search(ctx, "x", nil)
	if err != nil || len(rs) != 2 || rs[0] != lake || rs[1].Lat != 10 {
		t.Errorf("merged: %v %v", rs, err)
	}

	rest.calls = 0
	if _, err := (OwnFirst{&stub{rs: make([]Result, enoughOwn)}, rest}).Search(ctx, "x", nil); err != nil || rest.calls != 0 {
		t.Errorf("enough of our own: %v, %d calls outside", err, rest.calls)
	}
	down := &stub{err: errors.New("down")}
	if rs, err := (OwnFirst{&stub{rs: []Result{lake}}, down}).Search(ctx, "x", nil); err != nil || len(rs) != 1 {
		t.Errorf("outside down: %v %v", rs, err)
	}
	if _, err := (OwnFirst{&stub{}, down}).Search(ctx, "x", nil); err == nil {
		t.Error("nothing found and a searcher down must be an error")
	}
	if rs, err := (OwnFirst{&stub{}, &stub{}}).Search(ctx, "x", nil); err != nil || len(rs) != 0 {
		t.Errorf("no match: %v %v", rs, err)
	}
}

func TestOwnFirstPutsTheBestMatchFirst(t *testing.T) {
	own := &stub{rs: []Result{{Name: "Can Tho Noodles", Lat: 21}}}
	rest := &stub{rs: []Result{
		{Name: "Can Tho", Kind: "street", Lat: 1}, {Name: "Tho Hotel", Lat: 2}, {Name: "Tho Can House", Lat: 3},
		{Name: "Can Tho Bridge", Lat: 4}, {Name: "Can Tho", Kind: "house", Lat: 5}, {Name: "Cần Thơ", Kind: "city", Lat: 6},
	}}
	rs, err := OwnFirst{own, rest}.Search(context.Background(), "can tho", nil)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, r := range rs {
		names = append(names, r.Name)
	}
	if want := []string{"Cần Thơ", "Can Tho Noodles", "Can Tho Bridge", "Can Tho", "Tho Can House", "Tho Hotel", "Can Tho"}; !slices.Equal(names, want) {
		t.Errorf("got %q, want %q", names, want)
	}
}
