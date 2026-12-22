// Package selfcall hands long work to one of the API's own job routes. Cloud Run
// only gives a container processor time while a request is open, so work that
// outlives a person's request runs inside a second one.
package selfcall

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptrace"
	"time"
)

const sendTimeout = 6 * time.Second

// Post sends body to a job route and returns once the request is on its way.
// The answer comes when the work ends, and nobody waits for it. The client must
// have no timeout.
func Post(ctx context.Context, client *http.Client, log *slog.Logger, url, secret string, body []byte) error {
	sent := make(chan error, 1)
	report := func(err error) {
		select {
		case sent <- err:
		default:
		}
	}
	ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{WroteRequest: func(i httptrace.WroteRequestInfo) { report(i.Err) }})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+secret)
	req.Header.Set("Content-Type", "application/json")
	go func() {
		res, err := client.Do(req)
		if err == nil {
			_, _ = io.Copy(io.Discard, res.Body)
			_ = res.Body.Close()
			if res.StatusCode != http.StatusOK {
				log.Error("job refused or failed", "path", req.URL.Path, "status", res.StatusCode)
			}
		}
		report(err)
	}()
	select {
	case err := <-sent:
		return err
	case <-time.After(sendTimeout):
		return errors.New("the job route did not take the request in time")
	}
}
