package countries

import "testing"

func TestAt(t *testing.T) {
	for name, tc := range map[string]struct {
		lat, lng float64
		want     string
	}{
		"Tokyo":                       {35.7148, 139.7967, "JP"},
		"Sapporo":                     {43.0618, 141.3545, "JP"},
		"Hanoi":                       {21.0287, 105.8524, "VN"},
		"a boat in Ha Long Bay":       {20.8800, 107.1500, "VN"},
		"Lao Cai, by the border":      {22.4856, 103.9707, "VN"},
		"Hekou, across the river":     {22.5180, 103.9580, "CN"},
		"Bengaluru":                   {12.9763, 77.5929, "IN"},
		"Leh":                         {34.1642, 77.5848, "IN"},
		"Srinagar":                    {34.0837, 74.7973, "IN"},
		"Paris, which has no ISO_A2":  {48.8566, 2.3522, "FR"},
		"Oslo, the same":              {59.9139, 10.7522, "NO"},
		"Singapore":                   {1.2834, 103.8607, "SG"},
		"Johor Bahru":                 {1.4927, 103.7414, "MY"},
		"Hong Kong":                   {22.2940, 114.1690, "HK"},
		"Taipei":                      {25.0340, 121.5645, "TW"},
		"Rome":                        {41.8902, 12.4922, "IT"},
		"Maseru, inside South Africa": {-29.3151, 27.4869, "LS"},
		"Male":                        {4.1755, 73.5093, "MV"},
		"Kyrenia":                     {35.3364, 33.3199, "CY"},
		"Fiji, at 180":                {-16.8, 179.97, "FJ"},
		"middle of nowhere":           {-40, -120, ""},
		"no pin":                      {0, 0, ""},
		"not a position":              {120, 400, ""},
	} {
		if got := At(tc.lat, tc.lng); got != tc.want {
			t.Errorf("%s: got %q, want %q", name, got, tc.want)
		}
	}
}
