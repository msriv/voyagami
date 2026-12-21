# syntax=docker/dockerfile:1

FROM golang:1.25 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/ ./cmd/api ./cmd/places-import

# Static binary, no shell, no package manager, non-root user.
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/api /api
# Run by the places-import Cloud Run job (infra/scripts/import-places-dev.sh).
COPY --from=build /out/places-import /places-import
USER nonroot:nonroot
EXPOSE 8080
ENTRYPOINT ["/api"]
