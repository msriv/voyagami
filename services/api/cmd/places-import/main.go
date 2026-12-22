// Command places-import fills the places catalogue and the Explore photos.
//
//	places-import                 every city
//	places-import hanoi hoi-an    only these
//
// It needs GCP_PROJECT, MEDIA_BUCKET, PHOTO_BASE_URL (the API's public address)
// and VERTEX_LOCATION, where Gemini writes the places' stories. VERTEX_MODEL is optional.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"time"

	"cloud.google.com/go/firestore"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/media"
	"github.com/msriv/voyagami/services/api/internal/placesimport"
	"github.com/msriv/voyagami/services/api/internal/repo/firestorerepo"
	"github.com/msriv/voyagami/services/api/internal/vertex"
)

func main() {
	if err := run(context.Background(), os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "places-import:", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, ids []string) error {
	list := cities.All
	if len(ids) > 0 {
		list = nil
		for _, id := range ids {
			c, ok := cities.ByID(id)
			if !ok {
				return fmt.Errorf("unknown city %q", id)
			}
			list = append(list, c)
		}
	}
	project, bucketName, base, location := os.Getenv("GCP_PROJECT"), os.Getenv("MEDIA_BUCKET"), os.Getenv("PHOTO_BASE_URL"), os.Getenv("VERTEX_LOCATION")
	if project == "" || bucketName == "" || base == "" || location == "" {
		return errors.New("set GCP_PROJECT, MEDIA_BUCKET, PHOTO_BASE_URL and VERTEX_LOCATION")
	}
	database := os.Getenv("FIRESTORE_DATABASE")
	if database == "" {
		database = firestore.DefaultDatabaseID
	}
	client, err := firestore.NewClientWithDatabase(ctx, project, database)
	if err != nil {
		return fmt.Errorf("firestore: %w", err)
	}
	defer func() { _ = client.Close() }()
	bucket, err := media.New(ctx, bucketName)
	if err != nil {
		return err
	}
	defer func() { _ = bucket.Close() }()
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	im := placesimport.New(firestorerepo.NewCatalog(client), bucket, base, log)
	im.Gemini = &vertex.Client{Project: project, Location: location, Model: os.Getenv("VERTEX_MODEL"), HTTP: &http.Client{Timeout: 2 * time.Minute}}
	return im.Run(ctx, list)
}
