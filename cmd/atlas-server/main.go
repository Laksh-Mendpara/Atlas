package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"atlas/internal/atlas"
	"atlas/internal/telemetry"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	if err := run(); err != nil {
		slog.Error("atlas-server stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return errors.New("DATABASE_URL is required")
	}
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return err
	}
	defer db.Close()
	store := atlas.Store{DB: db}
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "migrate":
			if err := waitForDatabase(ctx, db); err != nil {
				return err
			}
			path := os.Getenv("ATLAS_MIGRATIONS")
			if path == "" {
				path = "migrations"
			}
			return store.Migrate(ctx, os.DirFS(path))
		case "import-benchmark":
			var report atlas.Benchmark
			if err := json.NewDecoder(os.Stdin).Decode(&report); err != nil {
				return err
			}
			return store.RecordBenchmark(ctx, report)
		default:
			return fmt.Errorf("unknown command %q", os.Args[1])
		}
	}
	shutdownTelemetry := telemetry.Init(ctx, "atlas-server")
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = shutdownTelemetry(ctx)
	}()
	cluster := atlas.NewCluster()
	namespace := os.Getenv("POD_NAMESPACE")
	if namespace != "" {
		cluster.Watch(ctx, store, namespace)
	}
	api := &atlas.API{
		Store: store, Cluster: cluster, Origin: os.Getenv("ATLAS_ORIGIN"),
		Tempo: os.Getenv("ATLAS_TEMPO_URL"), Loki: os.Getenv("ATLAS_LOKI_URL"), Prometheus: os.Getenv("ATLAS_PROMETHEUS_URL"),
		GitHubID: os.Getenv("GITHUB_OAUTH_CLIENT_ID"), GitHubSecret: os.Getenv("GITHUB_OAUTH_CLIENT_SECRET"),
		WorkerTokens:  map[string]string{"shared": os.Getenv("ATLAS_SHARED_TOKEN"), "personal": os.Getenv("ATLAS_PERSONAL_TOKEN")},
		BenchmarkMode: os.Getenv("ATLAS_MODE") == "benchmark", BenchmarkToken: os.Getenv("ATLAS_BENCHMARK_TOKEN"),
		HTTP: &http.Client{Timeout: 4 * time.Second},
	}
	if api.Origin == "" || api.WorkerTokens["shared"] == "" || api.WorkerTokens["personal"] == "" {
		return errors.New("origin and worker tokens are required")
	}
	api.ConfigureMetrics()
	go recoverJobs(ctx, store)
	public := &http.Server{Addr: ":8080", Handler: api.Public(), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 75 * time.Second}
	private := &http.Server{Addr: ":8081", Handler: api.Internal(), ReadHeaderTimeout: 3 * time.Second, IdleTimeout: 45 * time.Second}
	errs := make(chan error, 2)
	for _, server := range []*http.Server{public, private} {
		go func() { errs <- server.ListenAndServe() }()
	}
	slog.Info("ATLAS listening", "public", public.Addr, "internal", private.Addr)
	select {
	case <-ctx.Done():
	case err = <-errs:
		if errors.Is(err, http.ErrServerClosed) {
			err = nil
		}
	}
	deadline, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	_ = public.Shutdown(deadline)
	_ = private.Shutdown(deadline)
	return err
}

func recoverJobs(ctx context.Context, store atlas.Store) {
	reaper := time.NewTicker(500 * time.Millisecond)
	prune := time.NewTicker(time.Hour)
	defer reaper.Stop()
	defer prune.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-reaper.C:
			request, cancel := context.WithTimeout(ctx, 4*time.Second)
			err := store.Reap(request)
			cancel()
			if err != nil && ctx.Err() == nil {
				slog.Warn("lease recovery failed", "error", err)
			}
		case <-prune.C:
			request, cancel := context.WithTimeout(ctx, 20*time.Second)
			err := store.Prune(request)
			cancel()
			if err != nil && ctx.Err() == nil {
				slog.Warn("data retention cleanup failed", "error", err)
			}
		}
	}
}

func waitForDatabase(ctx context.Context, db *pgxpool.Pool) error {
	deadline, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	retry := time.NewTicker(time.Second)
	defer retry.Stop()
	for {
		probe, done := context.WithTimeout(deadline, 2*time.Second)
		err := db.Ping(probe)
		done()
		if err == nil {
			return nil
		}
		select {
		case <-deadline.Done():
			return fmt.Errorf("waiting for PostgreSQL: %w", err)
		case <-retry.C:
		}
	}
}
