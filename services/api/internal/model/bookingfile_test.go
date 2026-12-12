package model

import (
	"strings"
	"testing"
)

func TestBookingFileValidate(t *testing.T) {
	ok := BookingFile{ID: "f", BookingID: "b", Name: "ticket.pdf", ContentType: "application/pdf", Size: 1000}
	if err := ok.Validate(); err != nil {
		t.Fatalf("valid file: %v", err)
	}
	if got := ok.Object("t"); got != "trips/t/bookings/b/files/f" {
		t.Fatalf("object: %s", got)
	}
	for name, f := range map[string]func(*BookingFile){
		"no name":      func(f *BookingFile) { f.Name = " " },
		"long name":    func(f *BookingFile) { f.Name = strings.Repeat("a", 201) },
		"slash":        func(f *BookingFile) { f.Name = "../x.pdf" },
		"type":         func(f *BookingFile) { f.ContentType = "text/html" },
		"empty":        func(f *BookingFile) { f.Size = 0 },
		"too big":      func(f *BookingFile) { f.Size = MaxBookingFileSize + 1 },
		"no bookingId": func(f *BookingFile) { f.BookingID = "" },
	} {
		bad := ok
		f(&bad)
		if bad.Validate() == nil {
			t.Errorf("%s: want an error", name)
		}
	}
}
