package vertex

import "testing"

func TestHost(t *testing.T) {
	for loc, want := range map[string]string{
		"global":      "https://aiplatform.googleapis.com",
		"us-central1": "https://us-central1-aiplatform.googleapis.com",
	} {
		if got := Host(loc); got != want {
			t.Errorf("Host(%q) = %q, want %q", loc, got, want)
		}
	}
}
