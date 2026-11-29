package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"atlas/internal/atlas"
	"atlas/internal/executor"
	"atlas/internal/telemetry"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

type worker struct {
	identity    atlas.Worker
	base, token string
	http        *http.Client
	mu          sync.Mutex
	active      map[atlas.Lease]context.CancelFunc
	slow        *atlas.Command
	draining    atomic.Bool
	lastBeat    atomic.Int64
	stale       chan struct{}
}

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	shutdown := telemetry.Init(context.Background(), "atlas-worker")
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = shutdown(ctx)
	}()
	instance := &worker{
		identity: atlas.Worker{ID: atlas.NewID(), Pool: os.Getenv("ATLAS_POOL"), PodName: os.Getenv("POD_NAME"),
			PodUID: os.Getenv("POD_UID"), Capacity: atlas.Capacity},
		base: os.Getenv("ATLAS_SERVER_URL"), token: os.Getenv("ATLAS_WORKER_TOKEN"),
		http: &http.Client{Timeout: 2 * time.Second}, active: make(map[atlas.Lease]context.CancelFunc),
		stale: make(chan struct{}, 1),
	}
	if instance.base == "" || instance.token == "" {
		slog.Error("worker configuration is incomplete")
		os.Exit(1)
	}
	signals, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	if err := instance.run(signals); err != nil && !errors.Is(err, context.Canceled) {
		slog.Error("worker stopped", "worker", instance.identity.ID, "error", err)
		os.Exit(1)
	}
}

func (instance *worker) run(signals context.Context) error {
	probes := http.NewServeMux()
	probes.HandleFunc("GET /livez", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})
	probes.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if instance.draining.Load() || time.Since(time.Unix(0, instance.lastBeat.Load())) > 4*time.Second {
			http.Error(w, "waiting for registration and heartbeat", http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	server := &http.Server{Addr: ":8082", Handler: probes, ReadHeaderTimeout: 3 * time.Second}
	go func() {
		if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			slog.Error("probe listener stopped", "error", err)
		}
	}()
	defer server.Close()
	delay := 250 * time.Millisecond
	for {
		status, err := instance.post(signals, "/internal/workers/register", instance.identity, nil)
		if err == nil && status == http.StatusNoContent {
			break
		}
		select {
		case <-signals.Done():
			return signals.Err()
		case <-time.After(delay):
			delay = min(4*time.Second, delay*2)
		}
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	claimsCtx, cancelClaims := context.WithCancel(ctx)
	defer cancelClaims()
	go instance.heartbeatLoop(ctx)
	claimDone := make(chan struct{})
	go func() {
		defer close(claimDone)
		instance.claimLoop(claimsCtx, ctx)
	}()
	slog.Info("registered worker", "worker", instance.identity.ID, "pool", instance.identity.Pool, "pod", instance.identity.PodName)
	select {
	case <-signals.Done():
	case <-instance.stale:
		return errors.New("scheduler retired this worker identity")
	}
	instance.draining.Store(true)
	cancelClaims()
	<-claimDone
	deadline := time.NewTimer(32 * time.Second)
	defer deadline.Stop()
	poll := time.NewTicker(100 * time.Millisecond)
	defer poll.Stop()
	for {
		instance.mu.Lock()
		active := len(instance.active)
		instance.mu.Unlock()
		if active == 0 {
			_ = instance.heartbeat(ctx)
			return nil
		}
		select {
		case <-deadline.C:
			return nil
		case <-instance.stale:
			return nil
		case <-poll.C:
		}
	}
}

func (instance *worker) post(ctx context.Context, path string, payload, output any) (int, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return 0, err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, instance.base+path, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	request.Header.Set("Authorization", "Bearer "+instance.token)
	request.Header.Set("Content-Type", "application/json")
	if parent := telemetry.ContextString(ctx); parent != "" {
		request.Header.Set("traceparent", parent)
	}
	response, err := instance.http.Do(request)
	if err != nil {
		return 0, err
	}
	defer response.Body.Close()
	if output != nil && response.StatusCode == http.StatusOK {
		err = json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(output)
	}
	return response.StatusCode, err
}

func (instance *worker) heartbeatLoop(ctx context.Context) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		_ = instance.heartbeat(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (instance *worker) heartbeat(ctx context.Context) error {
	request := atlas.Heartbeat{WorkerID: instance.identity.ID, Draining: instance.draining.Load()}
	instance.mu.Lock()
	for lease := range instance.active {
		request.Leases = append(request.Leases, lease)
	}
	instance.mu.Unlock()
	var response atlas.HeartbeatResult
	status, err := instance.post(ctx, "/internal/workers/heartbeat", request, &response)
	if err != nil {
		return err
	}
	if status == http.StatusConflict {
		select {
		case instance.stale <- struct{}{}:
		default:
		}
		return errors.New("worker lease expired")
	}
	if status != http.StatusOK {
		return fmt.Errorf("unexpected heartbeat status %d", status)
	}
	instance.lastBeat.Store(time.Now().UnixNano())
	renewed := make(map[atlas.Lease]bool, len(response.Leases))
	for _, lease := range response.Leases {
		renewed[lease] = true
	}
	instance.mu.Lock()
	for _, lease := range request.Leases {
		if cancel := instance.active[lease]; cancel != nil && !renewed[lease] {
			cancel()
		}
	}
	newCommand := response.Command != nil && (instance.slow == nil || instance.slow.ID != response.Command.ID)
	instance.slow = response.Command
	instance.mu.Unlock()
	if newCommand && response.Command.Kind == "slow" {
		telemetry.Observe(ctx, "worker_slowdown", "worker", response.Command.RunID, "", 0)
	}
	if response.Command != nil && response.Command.Kind == "crash" {
		telemetry.Observe(ctx, "worker_crash", "worker", response.Command.RunID, "", 0)
		os.Exit(2)
	}
	return nil
}

func (instance *worker) claimLoop(claimsCtx, workCtx context.Context) {
	timer := time.NewTimer(0)
	defer timer.Stop()
	for {
		select {
		case <-claimsCtx.Done():
			return
		case <-timer.C:
		}
		wait := 200*time.Millisecond + time.Duration(time.Now().UnixNano()%75)*time.Millisecond
		instance.mu.Lock()
		free := instance.identity.Capacity - len(instance.active)
		instance.mu.Unlock()
		if free > 0 && time.Since(time.Unix(0, instance.lastBeat.Load())) < 4*time.Second {
			var jobs []atlas.Job
			status, err := instance.post(claimsCtx, "/internal/jobs/claim", struct {
				WorkerID string `json:"workerId"`
				Free     int    `json:"free"`
			}{instance.identity.ID, free}, &jobs)
			if err == nil && status == http.StatusOK && len(jobs) > 0 {
				for _, job := range jobs {
					instance.start(workCtx, job)
				}
				wait = 25 * time.Millisecond
			}
		}
		timer.Reset(wait)
	}
}

func (instance *worker) start(ctx context.Context, job atlas.Job) {
	ctx, cancel := context.WithTimeout(ctx, 28*time.Second)
	instance.mu.Lock()
	instance.active[job.Lease] = cancel
	var delay time.Duration
	if command := instance.slow; command != nil && command.Kind == "slow" &&
		command.RunID == job.RunID && time.Now().Before(command.Until) {
		delay = 1500 * time.Millisecond
	}
	instance.mu.Unlock()
	go func() {
		defer cancel()
		defer func() {
			instance.mu.Lock()
			delete(instance.active, job.Lease)
			instance.mu.Unlock()
		}()
		span := trace.SpanFromContext(ctx)
		if job.TraceContext != "" {
			ctx, span = otel.Tracer("atlas-worker").Start(telemetry.JobContext(ctx, job.TraceContext), "worker.execute")
			span.SetAttributes(attribute.String("atlas.job_id", job.ID), attribute.Int("atlas.attempt", job.Epoch))
			telemetry.Observe(ctx, "execution_started", "worker", job.RunID, job.ID, job.Epoch)
		}
		result, err := executor.Run(ctx, job, delay)
		if err != nil {
			span.SetStatus(codes.Error, "execution interrupted")
		}
		if job.TraceContext != "" {
			telemetry.Observe(ctx, "execution_finished", "worker", job.RunID, job.ID, job.Epoch)
		}
		span.End()
		if ctx.Err() != nil {
			return
		}
		request := atlas.Completion{WorkerID: instance.identity.ID, Epoch: job.Epoch, Result: result}
		if err != nil {
			request.Error = err.Error()
		}
		for {
			status, err := instance.post(ctx, "/internal/jobs/"+job.ID+"/complete", request, nil)
			if err == nil && status < http.StatusInternalServerError {
				return
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(250 * time.Millisecond):
			}
		}
	}()
}
