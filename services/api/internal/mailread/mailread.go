// Package mailread takes a raw email apart: who it says it is from, its words
// and its PDFs. Everything in it was written by a stranger, so nothing here is
// more than text to read, and every part is capped.
package mailread

import (
	"bytes"
	"encoding/base64"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net/mail"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
	"golang.org/x/text/encoding/htmlindex"
	"golang.org/x/text/transform"
)

const (
	// MaxPDFs is how many attached PDFs are kept. The rest are left out.
	MaxPDFs = 3
	// MaxPDFBytes is the biggest PDF kept.
	MaxPDFBytes = 4 << 20

	maxParts     = 50
	maxDepth     = 6
	maxTextBytes = 1 << 20
	maxFromRunes = 120
)

// Mail is what is left of an email once it is read.
type Mail struct {
	// From is the address in the From header. Anyone can write anything there.
	From string
	Text string
	PDFs [][]byte
}

// Read takes a raw RFC 5322 message apart. A broken part is skipped; only a
// message with no readable header is an error.
func Read(raw []byte) (Mail, error) {
	msg, err := mail.ReadMessage(bytes.NewReader(raw))
	if err != nil {
		// The parser's error can quote the message, so it is not passed on.
		return Mail{}, errors.New("mailread: not an email")
	}
	r := reader{}
	r.part(header{msg.Header.Get("Content-Type"), msg.Header.Get("Content-Transfer-Encoding"), msg.Header.Get("Content-Disposition")}, msg.Body, 0)
	out := Mail{From: from(msg.Header.Get("From")), PDFs: r.pdfs}
	// Confirmations say more in HTML than in their plain copy, which is often "view this in a browser".
	if out.Text = tidy(htmlText(r.html.String())); out.Text == "" {
		out.Text = tidy(r.plain.String())
	}
	return out, nil
}

func from(h string) string {
	s := h
	if a, err := (&mail.AddressParser{}).Parse(h); err == nil {
		s = a.Address
	}
	s = strings.TrimSpace(strings.Map(func(r rune) rune {
		if !unicode.IsPrint(r) {
			return -1
		}
		return r
	}, strings.ToValidUTF8(s, "")))
	if rs := []rune(s); len(rs) > maxFromRunes {
		s = string(rs[:maxFromRunes])
	}
	return s
}

type header struct{ contentType, encoding, disposition string }

type reader struct {
	plain, html strings.Builder
	pdfs        [][]byte
	parts       int
}

func (r *reader) part(h header, body io.Reader, depth int) {
	if r.parts++; r.parts > maxParts || depth > maxDepth {
		return
	}
	kind, params, err := mime.ParseMediaType(h.contentType)
	if err != nil {
		kind = "text/plain" // what a missing or broken type means
	}
	if strings.HasPrefix(kind, "multipart/") {
		mr := multipart.NewReader(body, params["boundary"])
		for r.parts <= maxParts {
			p, err := mr.NextRawPart()
			if err != nil {
				return
			}
			r.part(header{p.Header.Get("Content-Type"), p.Header.Get("Content-Transfer-Encoding"), p.Header.Get("Content-Disposition")}, p, depth+1)
		}
		return
	}
	body = decoded(h.encoding, body)
	disposition, named, _ := mime.ParseMediaType(h.disposition)
	name := strings.ToLower(named["filename"] + params["name"])
	switch {
	case kind == "message/rfc822": // forwarded as an attachment
		if inner, err := mail.ReadMessage(body); err == nil {
			r.part(header{inner.Header.Get("Content-Type"), inner.Header.Get("Content-Transfer-Encoding"), inner.Header.Get("Content-Disposition")}, inner.Body, depth+1)
		}
	case kind == "application/pdf" || strings.HasSuffix(name, ".pdf"):
		if len(r.pdfs) == MaxPDFs {
			return
		}
		// A PDF cut short or over the size says so by its length.
		if b, err := io.ReadAll(io.LimitReader(body, MaxPDFBytes+1)); err == nil && len(b) <= MaxPDFBytes && bytes.HasPrefix(b, []byte("%PDF")) {
			r.pdfs = append(r.pdfs, b)
		}
	case disposition == "attachment":
	case kind == "text/plain":
		r.write(&r.plain, params["charset"], body)
	case kind == "text/html":
		r.write(&r.html, params["charset"], body)
	}
}

func (r *reader) write(to *strings.Builder, charset string, body io.Reader) {
	if charset != "" {
		if enc, err := htmlindex.Get(charset); err == nil {
			body = transform.NewReader(body, enc.NewDecoder())
		}
	}
	// A broken end still leaves the words before it.
	b, _ := io.ReadAll(io.LimitReader(body, int64(maxTextBytes-to.Len())))
	to.WriteString(strings.ToValidUTF8(string(b), ""))
	to.WriteString("\n")
}

func decoded(encoding string, body io.Reader) io.Reader {
	switch strings.ToLower(strings.TrimSpace(encoding)) {
	case "base64":
		return base64.NewDecoder(base64.StdEncoding, body)
	case "quoted-printable":
		return quotedprintable.NewReader(body)
	}
	return body
}

// unseen are elements whose words nobody reads on the page.
var unseen = map[atom.Atom]bool{atom.Script: true, atom.Style: true, atom.Title: true, atom.Template: true}

// inline are elements that do not end a line. All others do.
var inline = map[atom.Atom]bool{atom.A: true, atom.B: true, atom.Strong: true, atom.I: true, atom.Em: true, atom.Span: true, atom.Font: true, atom.U: true, atom.Small: true, atom.Sup: true, atom.Sub: true}

func htmlText(s string) string {
	var out strings.Builder
	z := html.NewTokenizer(strings.NewReader(s))
	hidden := atom.Atom(0)
	for {
		switch z.Next() {
		case html.ErrorToken:
			return out.String()
		case html.TextToken:
			if hidden == 0 {
				out.WriteString(strings.Join(strings.Fields(" "+string(z.Text())+" "), " "))
				out.WriteByte(' ')
			}
		case html.StartTagToken, html.SelfClosingTagToken:
			name, _ := z.TagName()
			a := atom.Lookup(name)
			if hidden == 0 && unseen[a] {
				hidden = a
			}
			if !inline[a] {
				out.WriteByte('\n')
			}
		case html.EndTagToken:
			name, _ := z.TagName()
			a := atom.Lookup(name)
			if a == hidden {
				hidden = 0
			}
			if !inline[a] {
				out.WriteByte('\n')
			}
		}
	}
}

var blankLines = regexp.MustCompile(`\s*\n\s*`)

// tidy drops empty lines and invisible characters, which marketing mail is full of.
func tidy(s string) string {
	s = strings.Map(func(r rune) rune {
		switch {
		case r == '\n':
			return r
		case unicode.IsSpace(r):
			return ' '
		case unicode.Is(unicode.Cf, r), unicode.IsControl(r), r == '\u034f':
			return -1
		}
		return r
	}, s)
	return strings.TrimSpace(blankLines.ReplaceAllString(s, "\n"))
}

// Cut shortens s to at most n runes.
func Cut(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}
