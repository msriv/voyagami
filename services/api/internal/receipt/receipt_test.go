package receipt

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"golang.org/x/oauth2"

	"github.com/msriv/voyagami/services/api/internal/vertex"
)

func TestMinor(t *testing.T) {
	tests := []struct {
		in     string
		digits int
		want   int64
		ok     bool
	}{
		{"125000", 0, 125000, true},
		{"125000.00", 0, 125000, true}, // dong has no decimals
		{"125000.50", 0, 0, false},
		{"12.5", 2, 1250, true},
		{" 12 ", 2, 1200, true},
		{"1.234", 3, 1234, true},
		{"0", 2, 0, false},
		{"-5", 2, 0, false},
		{"1,200", 2, 0, false},
		{"", 2, 0, false},
		{".5", 2, 0, false},
		{"99999999999999999999", 0, 0, false},
	}
	for _, tt := range tests {
		if got, ok := minor(tt.in, tt.digits); got != tt.want || ok != tt.ok {
			t.Errorf("minor(%q, %d) = %d, %v; want %d, %v", tt.in, tt.digits, got, ok, tt.want, tt.ok)
		}
	}
}

func TestNormalize(t *testing.T) {
	var a answer
	if err := json.Unmarshal([]byte(`{"merchant":" Bun Cha 34 ","date":"2026-13-40","category":"dinner","currency":"","total":"235000",
		"items":[{"name":"2 x Bun cha","amount":"140000"},{"name":"","amount":"5"},{"name":"Discount","amount":"-10000"},{"name":"Beer","amount":"80000.00"}]}`), &a); err != nil {
		t.Fatal(err)
	}
	got, err := normalize(a, []string{"VND", "INR"})
	want := Receipt{Merchant: "Bun Cha 34", Currency: "VND", TotalMinor: 235000, Items: []Item{{"2 x Bun cha", 140000}, {"Beer", 80000}}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, %v; want %+v", got, err, want)
	}
	if _, err := normalize(answer{Currency: "VND"}, nil); !errors.Is(err, ErrUnreadable) {
		t.Errorf("no total: %v", err)
	}
	if _, err := normalize(answer{Total: "5"}, nil); !errors.Is(err, ErrUnreadable) {
		t.Errorf("no currency: %v", err)
	}
}

type staticToken struct{}

func (staticToken) Token() (*oauth2.Token, error) {
	return &oauth2.Token{AccessToken: "t", TokenType: "Bearer"}, nil
}

func TestGeminiRead(t *testing.T) {
	var sent string
	reply := `{"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"{\"merchant\":\"Cafe\",\"date\":\"2026-11-20\",\"category\":\"food\",\"currency\":\"eur\",\"total\":\"7.50\",\"items\":[]}"}]}}]}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		sent = string(b)
		_, _ = w.Write([]byte(reply))
	}))
	defer srv.Close()
	g := Gemini{Client: &vertex.Client{Project: "p", Location: "l", BaseURL: srv.URL, Tokens: staticToken{}}}

	got, _, err := g.Read(context.Background(), []byte("jpeg"), []string{"EUR", "INR"})
	want := Receipt{Merchant: "Cafe", Date: "2026-11-20", Category: "food", Currency: "EUR", TotalMinor: 750}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, %v", got, err)
	}
	if !strings.Contains(sent, "Likely currencies: EUR, INR") || !strings.Contains(sent, "image/jpeg") {
		t.Errorf("sent %s", sent)
	}
	reply = `{"promptFeedback":{"blockReason":"SAFETY"}}`
	if _, _, err := g.Read(context.Background(), nil, nil); !errors.Is(err, ErrUnreadable) {
		t.Errorf("blocked: %v", err)
	}
}
