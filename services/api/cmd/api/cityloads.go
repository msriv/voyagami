package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"cloud.google.com/go/compute/metadata"
	"cloud.google.com/go/firestore"

	"github.com/msriv/voyagami/services/api/internal/cityload"
	"github.com/msriv/voyagami/services/api/internal/config"
	"github.com/msriv/voyagami/services/api/internal/media"
	"github.com/msriv/voyagami/services/api/internal/places"
	"github.com/msriv/voyagami/services/api/internal/placesimport"
	"github.com/msriv/voyagami/services/api/internal/repo/firestorerepo"
	"github.com/msriv/voyagami/services/api/internal/server"
	"github.com/msriv/voyagami/services/api/internal/together"
	"github.com/msriv/voyagami/services/api/internal/vertex"
)

// photoLookups is lower than the import's own: each one waits on Wikimedia,
// and someone is waiting for the city.
const photoLookups = 15

// newCityLoader wires what loads a new city, and what suggests the next place
// to visit, whose photos come from the same importer. It works on Cloud Run only,
// because the API has to know its own address.
func newCityLoader(ctx context.Context, cfg config.Config, logger *slog.Logger, client *firestore.Client, photon places.Photon) (*cityload.Loader, server.Option, error) {
	if cfg.JobsSecret == "" || cfg.MediaBucket == "" || cfg.VertexLocation == "" || cfg.GCPProject == "" {
		return nil, nil, errors.New("JOBS_SECRET, MEDIA_BUCKET, VERTEX_LOCATION or GCP_PROJECT is not set")
	}
	self, err := ownURL(ctx)
	if err != nil {
		return nil, nil, err
	}
	bucket, err := media.New(ctx, cfg.MediaBucket)
	if err != nil {
		return nil, nil, err
	}
	catalog := firestorerepo.NewCatalog(client)
	im := placesimport.New(catalog, bucket, self, logger)
	im.Lookups, im.SaveEarly = photoLookups, true
	im.Gemini = &vertex.Client{Project: cfg.GCPProject, Location: cfg.VertexLocation, Model: cfg.VertexModel, HTTP: &http.Client{Timeout: time.Minute}}
	guide, err := together.Load()
	if err != nil {
		return nil, nil, err
	}
	return &cityload.Loader{
		Store: firestorerepo.NewCityLoads(client), Finder: photon, Catalog: catalog, Importer: im,
		Log: logger, HTTP: &http.Client{}, URL: self, Secret: cfg.JobsSecret,
	}, server.WithDestinationSuggestions(guide, self, im), nil
}

// ownURL is this Cloud Run service's address. It never comes from a request,
// because the jobs secret is sent there.
func ownURL(ctx context.Context) (string, error) {
	service := os.Getenv("K_SERVICE")
	if service == "" {
		return "", errors.New("not on Cloud Run")
	}
	at, err := metadata.GetWithContext(ctx, "instance/region") // projects/123/regions/asia-south1
	if err != nil {
		return "", fmt.Errorf("region: %w", err)
	}
	parts := strings.Split(at, "/")
	if len(parts) != 4 {
		return "", fmt.Errorf("region %q is not projects/N/regions/R", at)
	}
	return fmt.Sprintf("https://%s-%s.%s.run.app", service, parts[1], parts[3]), nil
}
