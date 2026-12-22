// Command places-import fills the places catalogue and the Explore photos.
//
//	places-import                 every city
//	places-import hanoi hoi-an    only these
//	places-import --due 4         up to 4 cities not imported for a month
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
	"strconv"
	"time"

	"cloud.google.com/go/firestore"

	"github.com/msriv/voyagami/services/api/internal/cities"
	"github.com/msriv/voyagami/services/api/internal/cityload"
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
	list, due := cities.All, 0
	if len(ids) == 2 && ids[0] == "--due" {
		var err error
		if due, err = strconv.Atoi(ids[1]); err != nil || due < 1 {
			return fmt.Errorf("--due %q is not a number of cities", ids[1])
		}
	} else if len(ids) > 0 {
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
	im.Gemini = &vertex.Client{Project: project, Location: location, Model: os.Getenv("VERTEX_MODEL"), HTTP: &http.Client{Timeout: time.Minute}}
	loads := firestorerepo.NewCityLoads(client)
	if due > 0 {
		if list, err = loads.Due(ctx, time.Now(), due); err != nil {
			return err
		}
	}
	var errs []error
	for _, c := range list {
		log.Info("city begins", "city", c.ID)
		// Planned before it starts, so a city that ends the whole run does not hold up the others every night.
		if c.Radius > 0 {
			errs = append(errs, loads.RefreshAt(ctx, c.ID, time.Now().Add(cityload.RefreshRetry)))
		}
		err := im.Run(ctx, []cities.City{c})
		if err == nil && c.Radius > 0 {
			err = loads.RefreshAt(ctx, c.ID, time.Now().Add(cityload.RefreshEvery))
		}
		errs = append(errs, err)
	}
	return errors.Join(errs...)
}
