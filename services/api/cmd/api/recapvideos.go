package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os/exec"

	"cloud.google.com/go/firestore"

	"github.com/msriv/voyagami/services/api/internal/config"
	"github.com/msriv/voyagami/services/api/internal/media"
	"github.com/msriv/voyagami/services/api/internal/recapvideo"
	"github.com/msriv/voyagami/services/api/internal/repo"
	"github.com/msriv/voyagami/services/api/internal/repo/firestorerepo"
	"github.com/msriv/voyagami/services/api/internal/selfcall"
	"github.com/msriv/voyagami/services/api/internal/server"
)

// recapVideoOptions wires the recap video. It needs the media bucket, ffmpeg,
// which the image carries, and Cloud Run, because the API calls itself to render.
func recapVideoOptions(ctx context.Context, cfg config.Config, logger *slog.Logger, client *firestore.Client, trips repo.Trips, devices repo.Devices) ([]server.Option, error) {
	if cfg.JobsSecret == "" || cfg.MediaBucket == "" {
		return nil, errors.New("JOBS_SECRET or MEDIA_BUCKET is not set")
	}
	ffmpeg, err := exec.LookPath("/ffmpeg")
	if err != nil {
		return nil, err
	}
	self, err := ownURL(ctx)
	if err != nil {
		return nil, err
	}
	bucket, err := media.New(ctx, cfg.MediaBucket)
	if err != nil {
		return nil, err
	}
	store := firestorerepo.NewRecapVideos(client)
	film := recapvideo.Film{
		Trips: trips, Stops: firestorerepo.NewStops(client), Journal: firestorerepo.NewJournal(client),
		Catalog: firestorerepo.NewCatalog(client), Media: bucket, FFmpeg: ffmpeg,
	}
	start := func(ctx context.Context) error {
		return selfcall.Post(context.WithoutCancel(ctx), &http.Client{}, logger, self+server.RecapVideosPath, cfg.JobsSecret, nil)
	}
	return []server.Option{
		server.WithRecapVideo(store, film, start),
		server.WithRecapJob(&recapvideo.Worker{Store: store, Renderer: film, Push: newPush(cfg, logger, devices), Logger: logger}, cfg.JobsSecret),
	}, nil
}
