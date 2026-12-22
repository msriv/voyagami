// Package media signs upload and download links for the private media bucket
// and checks what was uploaded. The API handles the bytes itself only for photos
// shared on the feed, which it has to clean and check.
package media

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/url"
	"time"

	"cloud.google.com/go/storage"
	"google.golang.org/api/iterator"

	"github.com/msriv/voyagami/services/api/internal/repo"
)

// Bucket is the media bucket. Links are signed with the runtime service
// account through IAM, so no key file is needed.
type Bucket struct {
	client *storage.Client
	name   string
}

// New opens the named bucket with the default credentials.
func New(ctx context.Context, name string) (*Bucket, error) {
	c, err := storage.NewClient(ctx)
	if err != nil {
		return nil, fmt.Errorf("media: %w", err)
	}
	return &Bucket{client: c, name: name}, nil
}

// MapPackObject is where a city's offline map is kept (infra/scripts/render-offline-maps.py makes it).
func MapPackObject(cityID string) string { return "maps/" + cityID + ".pack" }

// Close releases the client.
func (b *Bucket) Close() error { return b.client.Close() }

// lengthRange is the signed header that makes the bucket refuse a body larger than declared.
const lengthRange = "x-goog-content-length-range"

// UploadURL signs a PUT for object. The uploader must send headers exactly;
// they fix the content type and cap the size at maxSize bytes.
func (b *Bucket) UploadURL(object, contentType string, maxSize int64, expires time.Time) (string, map[string]string, error) {
	rng := fmt.Sprintf("0,%d", maxSize)
	u, err := b.client.Bucket(b.name).SignedURL(object, &storage.SignedURLOptions{
		Scheme: storage.SigningSchemeV4, Method: "PUT", Expires: expires,
		ContentType: contentType, Headers: []string{lengthRange + ":" + rng},
	})
	if err != nil {
		return "", nil, fmt.Errorf("media: sign upload: %w", err)
	}
	return u, map[string]string{"Content-Type": contentType, lengthRange: rng}, nil
}

// DownloadURL signs a GET for object that saves as filename.
func (b *Bucket) DownloadURL(object, filename string, expires time.Time) (string, error) {
	q := url.Values{}
	if d := mime.FormatMediaType("attachment", map[string]string{"filename": filename}); d != "" {
		q.Set("response-content-disposition", d)
	}
	u, err := b.client.Bucket(b.name).SignedURL(object, &storage.SignedURLOptions{
		Scheme: storage.SigningSchemeV4, Method: "GET", Expires: expires, QueryParameters: q,
	})
	if err != nil {
		return "", fmt.Errorf("media: sign download: %w", err)
	}
	return u, nil
}

// Stat answers the stored object's size and content type, or repo.ErrNotFound.
func (b *Bucket) Stat(ctx context.Context, object string) (int64, string, error) {
	a, err := b.client.Bucket(b.name).Object(object).Attrs(ctx)
	if errors.Is(err, storage.ErrObjectNotExist) {
		return 0, "", repo.ErrNotFound
	}
	if err != nil {
		return 0, "", fmt.Errorf("media: stat: %w", err)
	}
	return a.Size, a.ContentType, nil
}

// Open reads object, or answers repo.ErrNotFound. The caller closes it.
func (b *Bucket) Open(ctx context.Context, object string) (io.ReadCloser, int64, error) {
	r, err := b.client.Bucket(b.name).Object(object).NewReader(ctx)
	if errors.Is(err, storage.ErrObjectNotExist) {
		return nil, 0, repo.ErrNotFound
	}
	if err != nil {
		return nil, 0, fmt.Errorf("media: open: %w", err)
	}
	return r, r.Attrs.Size, nil
}

// Read answers the stored object's bytes, or repo.ErrNotFound. An object bigger
// than maxSize is an error.
func (b *Bucket) Read(ctx context.Context, object string, maxSize int64) ([]byte, error) {
	r, _, err := b.Open(ctx, object)
	if err != nil {
		return nil, err
	}
	defer func() { _ = r.Close() }()
	data, err := io.ReadAll(io.LimitReader(r, maxSize+1))
	if err != nil {
		return nil, fmt.Errorf("media: read: %w", err)
	}
	if int64(len(data)) > maxSize {
		return nil, errors.New("media: object is too big")
	}
	return data, nil
}

// Put stores data under object, replacing what was there.
func (b *Bucket) Put(ctx context.Context, object, contentType string, data []byte) error {
	w := b.client.Bucket(b.name).Object(object).NewWriter(ctx)
	w.ContentType = contentType
	if _, err := w.Write(data); err != nil {
		_ = w.Close()
		return fmt.Errorf("media: write: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("media: write: %w", err)
	}
	return nil
}

// DeletePrefix removes every object whose name starts with prefix.
func (b *Bucket) DeletePrefix(ctx context.Context, prefix string) error {
	it := b.client.Bucket(b.name).Objects(ctx, &storage.Query{Prefix: prefix})
	for {
		a, err := it.Next()
		if errors.Is(err, iterator.Done) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("media: list: %w", err)
		}
		if err := b.Delete(ctx, a.Name); err != nil {
			return err
		}
	}
}

// Delete removes object. A missing object is not an error.
func (b *Bucket) Delete(ctx context.Context, object string) error {
	err := b.client.Bucket(b.name).Object(object).Delete(ctx)
	if err == nil || errors.Is(err, storage.ErrObjectNotExist) {
		return nil
	}
	return fmt.Errorf("media: delete: %w", err)
}
