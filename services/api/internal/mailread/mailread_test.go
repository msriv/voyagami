package mailread

import (
	"encoding/base64"
	"strings"
	"testing"
)

func crlf(s string) []byte { return []byte(strings.ReplaceAll(s, "\n", "\r\n")) }

func TestReadsAForwardedConfirmation(t *testing.T) {
	pdf := base64.StdEncoding.EncodeToString([]byte("%PDF-1.4 ticket"))
	got, err := Read(crlf(`From: "Asha Rao" <asha@example.com>
To: k7m2qx9d4tab@example.org
Subject: Fwd: Your booking
Content-Type: multipart/mixed; boundary=outer

--outer
Content-Type: multipart/alternative; boundary=inner

--inner
Content-Type: text/plain; charset=utf-8

View this email in your browser.
--inner
Content-Type: text/html; charset=iso-8859-1
Content-Transfer-Encoding: quoted-printable

<html><head><title>x</title><style>p{color:red}</style></head><body>
<table><tr><td>H=F4tel <b>Old</b> Quarter</td><td>2 Feb 2027&nbsp;14:00</td></tr></table>
<script>alert(1)</script><p>Total &euro;80</p></body></html>
--inner--
--outer
Content-Type: application/octet-stream; name="ticket.PDF"
Content-Disposition: attachment; filename="ticket.PDF"
Content-Transfer-Encoding: base64

` + pdf + `
--outer
Content-Type: application/pdf
Content-Disposition: attachment; filename="virus.pdf"

MZ not a pdf
--outer
Content-Type: text/plain
Content-Disposition: attachment; filename="notes.txt"

private notes
--outer--
`))
	if err != nil {
		t.Fatal(err)
	}
	if want := "Hôtel Old Quarter\n2 Feb 2027 14:00\nTotal €80"; got.Text != want {
		t.Errorf("text %q, want %q", got.Text, want)
	}
	if got.From != "asha@example.com" || len(got.PDFs) != 1 || string(got.PDFs[0]) != "%PDF-1.4 ticket" {
		t.Errorf("from %q, pdfs %q", got.From, got.PDFs)
	}
}

func TestReadsPlainAndAttachedMails(t *testing.T) {
	got, err := Read(crlf("From: a@example.com\n\nSeat 12A\n"))
	if err != nil || got.Text != "Seat 12A" {
		t.Errorf("plain: %+v, %v", got, err)
	}
	got, err = Read(crlf("From: a@example.com\nContent-Type: multipart/mixed; boundary=b\n\n--b\nContent-Type: message/rfc822\n\nFrom: air@example.net\nContent-Type: text/plain\n\nFlight VN 123\n--b--\n"))
	if err != nil || got.Text != "Flight VN 123" || got.From != "a@example.com" {
		t.Errorf("attached mail: %+v, %v", got, err)
	}
	if _, err := Read([]byte("no headers here")); err == nil || strings.Contains(err.Error(), "headers here") {
		t.Errorf("garbage: %v", err)
	}
}

func TestReadIsBounded(t *testing.T) {
	big := base64.StdEncoding.EncodeToString(append([]byte("%PDF"), make([]byte, MaxPDFBytes)...))
	part := "--b\r\nContent-Type: application/pdf\r\nContent-Transfer-Encoding: base64\r\n\r\n"
	small := part + base64.StdEncoding.EncodeToString([]byte("%PDF ok")) + "\r\n"
	got, err := Read([]byte("From: " + strings.Repeat("x", 500) + "\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n" + part + big + "\r\n" + strings.Repeat(small, 5) + "--b--\r\n"))
	if err != nil || len(got.PDFs) != MaxPDFs || len(got.PDFs[0]) != 7 || len(got.From) != maxFromRunes {
		t.Fatalf("%d pdfs, from %d, %v", len(got.PDFs), len(got.From), err)
	}
	// Multiparts inside multiparts stop at a depth, and a mail with no boundary ends.
	deep := "From: a@example.com\r\n" + strings.Repeat("Content-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\n", 40)
	if _, err := Read([]byte(deep)); err != nil {
		t.Fatal(err)
	}
	if got, err := Read([]byte("From: a@example.com\r\nContent-Type: multipart/mixed\r\n\r\nx")); err != nil || got.Text != "" {
		t.Fatalf("%+v, %v", got, err)
	}
}
