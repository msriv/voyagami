package server

import (
	"context"
	"errors"
	"io"
	"regexp"
	"time"

	"github.com/msriv/voyagami/services/api/internal/api"
	"github.com/msriv/voyagami/services/api/internal/model"
	"github.com/msriv/voyagami/services/api/internal/placesimport"
	"github.com/msriv/voyagami/services/api/internal/repo"
)

// PhotoStore reads the open place photos. media.Bucket implements it.
type PhotoStore interface {
	// Open answers repo.ErrNotFound for a missing object.
	Open(ctx context.Context, object string) (io.ReadCloser, int64, error)
}

// PhotoCopier copies a photo from Wikimedia Commons into the bucket.
// placesimport.Importer implements it.
type PhotoCopier interface {
	CopyPhoto(ctx context.Context, name, thumb string) error
}

// WithPhotos turns on the photo route. Without it the route answers 503.
func WithPhotos(p PhotoStore) Option { return func(h *handlers) { h.photos = p } }

const copyPhotoFor = 15 * time.Second

// photoName is what the places import calls its files. Nothing else in the
// bucket, such as booking files, can be reached by it.
var photoName = regexp.MustCompile(`^[0-9a-f]{24}\.jpg$`)

// GetPhoto serves one openly licensed photo from the media bucket.
func (h *handlers) GetPhoto(ctx context.Context, req api.GetPhotoRequestObject) (api.GetPhotoResponseObject, error) {
	if h.photos == nil {
		return api.GetPhoto503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoCatalog))}, nil
	}
	missing := api.GetPhoto404JSONResponse{NotFoundJSONResponse: api.NotFoundJSONResponse(errBody(ctx, codeNotFound, "No such photo."))}
	if !photoName.MatchString(req.Name) {
		return missing, nil
	}
	open := func() (body io.ReadCloser, size int64, err error) {
		err = repo.ErrNotFound
		if req.Params.Size != nil {
			body, size, err = h.photos.Open(ctx, placesimport.SmallPhotoPrefix+req.Name)
		}
		if errors.Is(err, repo.ErrNotFound) { // the full size stands in for a missing small one
			body, size, err = h.photos.Open(ctx, placesimport.PhotoPrefix+req.Name)
		}
		return body, size, err
	}
	body, size, err := open()
	if errors.Is(err, repo.ErrNotFound) && h.together != nil {
		// The first person to see a suggested place fetches its photo for everyone.
		if ph, ok := h.together.Photo(req.Name); ok {
			copying, cancel := context.WithTimeout(ctx, copyPhotoFor)
			defer cancel()
			if err := h.copier.CopyPhoto(copying, req.Name, ph.Thumb); err != nil {
				return api.GetPhoto503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, "The photo is not here yet. Try again later."))}, nil
			}
			body, size, err = open()
		}
	}
	if errors.Is(err, repo.ErrNotFound) {
		return missing, nil
	}
	if err != nil {
		return nil, err
	}
	cache := "public, max-age=31536000, immutable"
	return api.GetPhoto200ImagejpegResponse{
		Body: body, ContentLength: size,
		Headers: api.GetPhoto200ResponseHeaders{CacheControl: &cache},
	}, nil
}

func photoTo(p model.PlacePhoto) api.CatalogPlacePhoto {
	return api.CatalogPlacePhoto{Url: p.URL, SmallUrl: p.URL + "?size=small", Attribution: p.Attribution, Source: p.Source, Licence: p.Licence}
}

// firstPhoto is the photo that stands for a place, or nil when it has none.
func firstPhoto(p model.CatalogPlace) *api.CatalogPlacePhoto {
	if len(p.Photos) == 0 {
		return nil
	}
	ph := photoTo(p.Photos[0])
	return &ph
}

// ListDestinations lists the cities that have a photo.
func (h *handlers) ListDestinations(ctx context.Context, _ api.ListDestinationsRequestObject) (api.ListDestinationsResponseObject, error) {
	if h.catalog == nil {
		return api.ListDestinations503JSONResponse{UnavailableJSONResponse: api.UnavailableJSONResponse(errBody(ctx, codeUnavailable, msgNoCatalog))}, nil
	}
	all, err := h.catalog.Destinations(ctx)
	if err != nil {
		return nil, err
	}
	out := api.DestinationCardList{Destinations: make([]api.DestinationCard, len(all))}
	for i, d := range all {
		out.Destinations[i] = api.DestinationCard{Name: d.Name, CountryCode: d.CountryCode, Photo: photoTo(d.Photo)}
	}
	return api.ListDestinations200JSONResponse(out), nil
}
