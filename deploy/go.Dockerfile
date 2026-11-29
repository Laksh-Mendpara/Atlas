FROM golang:1.25.9-bookworm AS build
WORKDIR /source
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY cmd ./cmd
COPY internal ./internal
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -o /out/ ./cmd/...

FROM gcr.io/distroless/static-debian12:nonroot AS server
COPY --from=build /out/atlas-server /usr/local/bin/atlas-server
COPY --from=build /out/atlas-benchmark /usr/local/bin/atlas-benchmark
COPY migrations /migrations
ENV ATLAS_MIGRATIONS=/migrations
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/atlas-server"]

FROM gcr.io/distroless/static-debian12:nonroot AS worker
COPY --from=build /out/atlas-worker /usr/local/bin/atlas-worker
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/atlas-worker"]
