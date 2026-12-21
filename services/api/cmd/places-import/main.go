// Command places-import fills the places catalogue and the Explore photos.
//
//	places-import                 every city
//	places-import hanoi hoi-an    only these
//
// It needs GCP_PROJECT, MEDIA_BUCKET and PHOTO_BASE_URL (the API's public address).
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"

	"cloud.google.com/go/firestore"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/media"
	"github.com/msriv/voyagami/services/api/internal/placesimport"
	"github.com/msriv/voyagami/services/api/internal/repo/firestorerepo"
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
	project, bucketName, base := os.Getenv("GCP_PROJECT"), os.Getenv("MEDIA_BUCKET"), os.Getenv("PHOTO_BASE_URL")
	if project == "" || bucketName == "" || base == "" {
		return errors.New("set GCP_PROJECT, MEDIA_BUCKET and PHOTO_BASE_URL")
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
	return placesimport.New(firestorerepo.NewCatalog(client), bucket, base, log).Run(ctx, list)
}
