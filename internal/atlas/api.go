package atlas

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"atlas/internal/telemetry"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"github.com/jackc/pgx/v5"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
)

type API struct {
	Store          Store
	Cluster        *Cluster
	Origin         string
	Tempo          string
	Loki           string
	Prometheus     string
	GitHubID       string
	GitHubSecret   string
	WorkerTokens   map[string]string
	BenchmarkToken string
	BenchmarkMode  bool
	HTTP           *http.Client
	Registry       *prometheus.Registry
	Requests       *prometheus.HistogramVec
	Actions        *prometheus.CounterVec
	Vitals         *prometheus.HistogramVec
	Scheduling     *prometheus.HistogramVec
}

func (api *API) ConfigureMetrics() {
	api.Registry = prometheus.NewRegistry()
	api.Requests = prometheus.NewHistogramVec(prometheus.HistogramOpts{
		Name: "atlas_http_request_duration_seconds", Help: "HTTP request duration by route, method, and status.",
	}, []string{"route", "method", "status"})
	api.Actions = prometheus.NewCounterVec(prometheus.CounterOpts{
		Name: "atlas_actions_total", Help: "ATLAS operations by action and outcome.",
	}, []string{"action", "outcome"})
	api.Vitals = prometheus.NewHistogramVec(prometheus.HistogramOpts{
		Name: "atlas_web_vital", Help: "Browser timing samples in milliseconds, except CLS.",
		Buckets: []float64{.05, .1, .25, 1, 50, 100, 200, 500, 1000, 2500, 4000, 10000},
	}, []string{"name"})
	api.Scheduling = prometheus.NewHistogramVec(prometheus.HistogramOpts{
		Name: "atlas_queue_to_claim_seconds", Help: "Time to first claim by pool.",
		Buckets: []float64{.01, .05, .1, .25, .5, 1, 2, 5, 10, 30, 60, 180},
	}, []string{"pool"})
	api.Registry.MustRegister(api.Requests, api.Actions, api.Vitals, api.Scheduling, &stateCollector{api: api})
}

func (api *API) Public() http.Handler {
	mux := http.NewServeMux()
	api.handle(mux, "GET /livez", empty)
	api.handle(mux, "GET /readyz", api.ready)
	api.handle(mux, "GET /api/status", api.status)
	api.handle(mux, "POST /api/contact", api.contact)
	api.handle(mux, "GET /api/observability/metrics", api.runtimeHistory)
	api.handle(mux, "POST /api/session", api.session)
	api.handle(mux, "GET /api/auth/github", api.githubStart)
	api.handle(mux, "GET /api/auth/github/callback", api.githubCallback)
	api.handle(mux, "POST /api/auth/logout", api.logout)
	api.handle(mux, "POST /api/experiments", api.createExperiment)
	api.handle(mux, "GET /api/experiments/{id}", api.snapshot)
	api.handle(mux, "GET /api/experiments/{id}/workers", api.workers)
	api.handle(mux, "GET /api/experiments/{id}/events", api.events)
	api.handle(mux, "GET /api/experiments/{id}/inspect", api.inspectRun)
	api.handle(mux, "GET /api/experiments/{id}/jobs", api.jobs)
	api.handle(mux, "POST /api/experiments/{id}/jobs", api.submit)
	api.handle(mux, "POST /api/experiments/{id}/chaos/{kind}", api.fault)
	api.handle(mux, "GET /api/experiments/{id}/traces/{trace}", api.trace)
	api.handle(mux, "GET /api/benchmarks", api.benchmarks)
	api.handle(mux, "POST /api/telemetry/vitals", api.webVitals)
	mux.HandleFunc("GET /ws/experiments/{id}", api.stream)
	return mux
}

func (api *API) Internal() http.Handler {
	mux := http.NewServeMux()
	api.handle(mux, "POST /internal/workers/register", api.register)
	api.handle(mux, "POST /internal/workers/heartbeat", api.beat)
	api.handle(mux, "POST /internal/jobs/claim", api.claim)
	api.handle(mux, "POST /internal/jobs/{id}/complete", api.complete)
	mux.HandleFunc("GET /internal/scaling/{pool}", api.scaling)
	mux.Handle("/metrics", promhttp.HandlerFor(api.Registry, promhttp.HandlerOpts{}))
	if api.BenchmarkMode {
		mux.HandleFunc("POST /internal/benchmark/start", api.benchmarkStart)
		mux.HandleFunc("GET /internal/benchmark/{id}", api.benchmarkState)
		mux.HandleFunc("POST /internal/benchmark/{id}/crash", api.benchmarkCrash)
	}
	return mux
}

type timedResponse struct {
	http.ResponseWriter
	status int
}

func (writer *timedResponse) WriteHeader(status int) {
	writer.status = status
	writer.ResponseWriter.WriteHeader(status)
}

func (api *API) handle(mux *http.ServeMux, pattern string, handler http.HandlerFunc) {
	mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()
		requestID := NewID()
		w.Header().Set("X-Request-ID", requestID)
		writer := &timedResponse{ResponseWriter: w, status: http.StatusOK}
		base := r.Context()
		if strings.HasPrefix(r.URL.Path, "/internal/jobs/") {
			base = telemetry.Incoming(r)
		}
		if pattern == "POST /api/experiments/{id}/jobs" || telemetry.TraceID(base) != "" {
			ctx, span := otel.Tracer("atlas-http").Start(base, pattern)
			defer span.End()
			r = r.WithContext(ctx)
		}
		defer func() {
			elapsed := time.Since(started)
			api.Requests.WithLabelValues(pattern, r.Method, strconv.Itoa(writer.status)).Observe(elapsed.Seconds())
			level := slog.LevelInfo
			switch {
			case writer.status >= 500:
				level = slog.LevelError
			case writer.status == http.StatusTooManyRequests:
				level = slog.LevelWarn
			case strings.HasPrefix(r.URL.Path, "/internal/"), pattern == "GET /readyz", pattern == "GET /livez":
				level = slog.LevelDebug
			}
			slog.Log(r.Context(), level, "HTTP request completed",
				"request_id", requestID, "route", pattern, "status", writer.status,
				"duration_ms", elapsed.Milliseconds(), "trace_id", telemetry.TraceID(r.Context()))
		}()
		handler.ServeHTTP(writer, r)
	})
}

func empty(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) }

func (api *API) ready(w http.ResponseWriter, r *http.Request) {
	if err := api.Store.DB.Ping(r.Context()); err != nil {
		http.Error(w, "database unavailable", http.StatusServiceUnavailable)
		return
	}
	empty(w, r)
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func fail(w http.ResponseWriter, err error) {
	status, code, message := http.StatusInternalServerError, "internal_error", "The lab could not complete this request."
	switch {
	case errors.Is(err, ErrMissing):
		status, code, message = http.StatusNotFound, "not_found", "This resource is unavailable."
	case errors.Is(err, ErrInvalid):
		status, code, message = http.StatusBadRequest, "invalid_request", "Check the request and try again."
	case errors.Is(err, ErrLimit):
		status, code, message = http.StatusTooManyRequests, "action_limit", "This session or run reached its action limit. Try again shortly."
		w.Header().Set("Retry-After", "60")
	case errors.Is(err, ErrPoolBusy):
		status, code, message = http.StatusConflict, "pool_busy", "The personal worker pool is busy. Try again once the current run finishes."
	case errors.Is(err, ErrStale):
		status, code, message = http.StatusConflict, "stale_lease", "This worker no longer owns the lease."
	case errors.Is(err, ErrConflict):
		status, code, message = http.StatusConflict, "conflict", "The lab state changed. Refresh and try again."
	default:
		slog.Error("request failed", "request_id", w.Header().Get("X-Request-ID"), "error_type", fmt.Sprintf("%T", err))
	}
	writeJSON(w, status, map[string]string{"code": code, "message": message})
}

func respond(w http.ResponseWriter, status int, value any, err error) {
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, status, value)
}

func decode(w http.ResponseWriter, r *http.Request, value any) bool {
	body := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10))
	body.DisallowUnknownFields()
	if err := body.Decode(value); err != nil {
		fail(w, ErrInvalid)
		return false
	}
	if err := body.Decode(new(any)); err != io.EOF {
		fail(w, ErrInvalid)
		return false
	}
	return true
}

func (api *API) originOK(r *http.Request) bool {
	return r.Header.Get("Origin") == api.Origin
}

func (api *API) checkOrigin(w http.ResponseWriter, r *http.Request) bool {
	if api.originOK(r) {
		return true
	}
	writeJSON(w, http.StatusForbidden, map[string]string{"code": "origin", "message": "This action must originate from the ATLAS site."})
	return false
}

func requestIP(r *http.Request) string {
	if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" {
		parts := strings.Split(forwarded, ",")
		if ip := net.ParseIP(strings.TrimSpace(parts[len(parts)-1])); ip != nil {
			return ip.String()
		}
	}
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return ip
}

func (api *API) rate(w http.ResponseWriter, r *http.Request, subject, action string, limit int) bool {
	allowed, err := api.Store.Allow(r.Context(), subject, action, limit)
	if err == nil && !allowed {
		err = ErrLimit
	}
	if err != nil {
		fail(w, err)
		return false
	}
	return true
}

func (api *API) user(r *http.Request) (Actor, string, error) {
	cookie, err := r.Cookie("atlas_session")
	if errors.Is(err, http.ErrNoCookie) {
		return Actor{}, "", nil
	}
	if err != nil {
		return Actor{}, "", err
	}
	if len(cookie.Value) != 64 {
		return Actor{}, "", nil
	}
	actor, err := api.Store.Session(r.Context(), cookie.Value)
	if errors.Is(err, pgx.ErrNoRows) {
		return Actor{}, "", nil
	}
	return actor, cookie.Value, err
}

func (api *API) setCookie(w http.ResponseWriter, name, value, path string, age int) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: value, Path: path, MaxAge: age, HttpOnly: true,
		Secure: strings.HasPrefix(api.Origin, "https://"), SameSite: http.SameSiteLaxMode})
}

func (api *API) session(w http.ResponseWriter, r *http.Request) {
	if !api.checkOrigin(w, r) {
		return
	}
	actor, _, err := api.user(r)
	if err == nil && actor.ID == "" {
		if !api.rate(w, r, requestIP(r), "new_session_ip", 15) {
			return
		}
		var token string
		actor, token, err = api.Store.Guest(r.Context())
		if err == nil {
			api.setCookie(w, "atlas_session", token, "/", 7*24*3600)
		}
	}
	respond(w, http.StatusOK, map[string]any{"user": actor, "github": api.GitHubID != "" && api.GitHubSecret != ""}, err)
}

func (api *API) mutation(w http.ResponseWriter, r *http.Request, action string, limit int) (Actor, bool) {
	if !api.checkOrigin(w, r) {
		return Actor{}, false
	}
	if api.BenchmarkMode {
		fail(w, ErrMissing)
		return Actor{}, false
	}
	actor, _, err := api.user(r)
	if err != nil {
		fail(w, err)
		return Actor{}, false
	}
	if actor.ID == "" {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"code": "session_required", "message": "Start a guest session and try again."})
		return Actor{}, false
	}
	return actor, api.rate(w, r, actor.ID, action, limit) && api.rate(w, r, requestIP(r), action+"_ip", limit*3)
}

func (api *API) createExperiment(w http.ResponseWriter, r *http.Request) {
	actor, ok := api.mutation(w, r, "experiment", 5)
	if !ok {
		return
	}
	id, err := api.Store.CreateExperiment(r.Context(), actor)
	respond(w, http.StatusCreated, map[string]string{"id": id}, err)
}

func (api *API) state(r *http.Request, actor Actor) (Snapshot, error) {
	state, err := api.Store.Snapshot(r.Context(), r.PathValue("id"), actor)
	if !state.PoolOccupied {
		state.Scale = api.Cluster.Scale(state.Pool)
	}
	return state, err
}

func (api *API) snapshot(w http.ResponseWriter, r *http.Request) {
	actor, _, err := api.user(r)
	if err != nil {
		fail(w, err)
		return
	}
	state, err := api.state(r, actor)
	respond(w, http.StatusOK, state, err)
}

func (api *API) workers(w http.ResponseWriter, r *http.Request) {
	actor, _, err := api.user(r)
	if err != nil {
		fail(w, err)
		return
	}
	state, err := api.state(r, actor)
	respond(w, http.StatusOK, state.Workers, err)
}

func (api *API) events(w http.ResponseWriter, r *http.Request) {
	actor, _, err := api.user(r)
	if err != nil {
		fail(w, err)
		return
	}
	after := r.URL.Query().Get("after")
	cursor, err := parseCursor(after)
	if err != nil {
		fail(w, err)
		return
	}
	events, reset, err := api.Store.Events(r.Context(), r.PathValue("id"), actor, cursor, after == "")
	respond(w, http.StatusOK, map[string]any{"events": events, "reset": reset}, err)
}

func parseCursor(raw string) (int64, error) {
	if raw == "" {
		return 0, nil
	}
	cursor, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || cursor < 0 {
		return 0, ErrInvalid
	}
	return cursor, nil
}

func (api *API) submit(w http.ResponseWriter, r *http.Request) {
	actor, ok := api.mutation(w, r, "submit", 5)
	if !ok {
		return
	}
	key := r.Header.Get("Idempotency-Key")
	if len(key) < 8 || len(key) > 80 {
		fail(w, ErrInvalid)
		return
	}
	var request Submission
	if !decode(w, r, &request) {
		return
	}
	ctx, span := otel.Tracer("atlas-store").Start(r.Context(), "postgres.submit_jobs")
	defer span.End()
	run, err := api.Store.Submit(ctx, actor, r.PathValue("id"), key, telemetry.ContextString(ctx), telemetry.TraceID(ctx), request, false)
	api.count("submission", err)
	respond(w, http.StatusAccepted, map[string]string{"runId": run}, err)
}

func (api *API) fault(w http.ResponseWriter, r *http.Request) {
	actor, ok := api.mutation(w, r, "fault", 8)
	if !ok {
		return
	}
	key := r.Header.Get("Idempotency-Key")
	if len(key) < 8 || len(key) > 80 {
		fail(w, ErrInvalid)
		return
	}
	var request struct {
		WorkerID string `json:"workerId"`
		RunID    string `json:"runId"`
	}
	if !decode(w, r, &request) {
		return
	}
	id, err := api.Store.Fault(r.Context(), actor, r.PathValue("id"), key, request.RunID, request.WorkerID, r.PathValue("kind"))
	api.count("fault", err)
	respond(w, http.StatusAccepted, map[string]string{"id": id}, err)
}

func (api *API) count(action string, err error) {
	outcome := "ok"
	if errors.Is(err, ErrStale) {
		outcome = "stale"
	} else if err != nil {
		outcome = "error"
	}
	api.Actions.WithLabelValues(action, outcome).Inc()
}

func (api *API) stream(w http.ResponseWriter, r *http.Request) {
	requestID := NewID()
	w.Header().Set("X-Request-ID", requestID)
	logger := slog.With("request_id", requestID, "route", "GET /ws/experiments/{id}")
	if !api.checkOrigin(w, r) {
		return
	}
	actor, _, err := api.user(r)
	if err != nil {
		fail(w, err)
		return
	}
	if !api.rate(w, r, requestIP(r), "stream_ip", 60) {
		return
	}
	experiment := r.PathValue("id")
	if _, err = experimentPool(r.Context(), api.Store.DB, experiment, actor); err != nil {
		fail(w, err)
		return
	}
	after, err := parseCursor(r.URL.Query().Get("after"))
	if err != nil {
		fail(w, err)
		return
	}
	connection, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer connection.CloseNow()
	started := time.Now()
	logger.Info("WebSocket opened")
	defer func() {
		logger.Info("WebSocket closed", "duration_ms", time.Since(started).Milliseconds())
	}()
	connection.SetReadLimit(1024)
	ctx, cancel := context.WithTimeout(connection.CloseRead(r.Context()), 5*time.Minute)
	defer cancel()
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		rows, reset, err := api.Store.Events(ctx, experiment, actor, after, false)
		if err != nil {
			if ctx.Err() == nil {
				logger.Warn("WebSocket event read failed")
			}
			return
		}
		state, err := api.state(r.WithContext(ctx), actor)
		if err != nil {
			return
		}
		if reset {
			after = state.Cursor
		} else if len(rows) > 0 {
			after = rows[len(rows)-1].Cursor
		}
		frame := map[string]any{"type": "snapshot", "snapshot": state, "events": rows, "cursor": after, "reset": reset}
		writeCtx, done := context.WithTimeout(ctx, 5*time.Second)
		err = wsjson.Write(writeCtx, connection, frame)
		done()
		if err != nil {
			return
		}
		if len(rows) == 250 {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (api *API) workerPool(w http.ResponseWriter, r *http.Request) string {
	for pool, secret := range api.WorkerTokens {
		if bearer(r.Header.Get("Authorization"), secret) {
			return pool
		}
	}
	w.WriteHeader(http.StatusUnauthorized)
	return ""
}

func (api *API) register(w http.ResponseWriter, r *http.Request) {
	pool := api.workerPool(w, r)
	if pool == "" {
		return
	}
	var worker Worker
	if !decode(w, r, &worker) {
		return
	}
	if err := api.Store.Register(r.Context(), worker, pool); err != nil {
		fail(w, err)
		return
	}
	empty(w, r)
}

func (api *API) beat(w http.ResponseWriter, r *http.Request) {
	pool := api.workerPool(w, r)
	if pool == "" {
		return
	}
	var beat Heartbeat
	if !decode(w, r, &beat) {
		return
	}
	response, err := api.Store.Beat(r.Context(), pool, beat)
	respond(w, http.StatusOK, response, err)
}

func (api *API) claim(w http.ResponseWriter, r *http.Request) {
	pool := api.workerPool(w, r)
	if pool == "" {
		return
	}
	var request struct {
		WorkerID string `json:"workerId"`
		Free     int    `json:"free"`
	}
	if !decode(w, r, &request) {
		return
	}
	jobs, err := api.Store.Claim(r.Context(), pool, request.WorkerID, request.Free)
	if len(jobs) > 0 {
		api.Actions.WithLabelValues("claim", "ok").Add(float64(len(jobs)))
	}
	for _, job := range jobs {
		if job.Epoch == 1 {
			api.Scheduling.WithLabelValues(pool).Observe(job.QueueSeconds)
		}
	}
	respond(w, http.StatusOK, jobs, err)
}

func (api *API) complete(w http.ResponseWriter, r *http.Request) {
	pool := api.workerPool(w, r)
	if pool == "" {
		return
	}
	var request Completion
	if !decode(w, r, &request) {
		return
	}
	ctx := r.Context()
	if telemetry.TraceID(ctx) != "" {
		traceCtx, span := otel.Tracer("atlas-store").Start(ctx, "postgres.commit_result")
		defer span.End()
		span.SetAttributes(attribute.String("atlas.job_id", r.PathValue("id")), attribute.Int("atlas.attempt", request.Epoch))
		ctx = traceCtx
	}
	err := api.Store.Complete(ctx, pool, r.PathValue("id"), request)
	api.count("complete", err)
	if err != nil {
		fail(w, err)
		return
	}
	empty(w, r)
}

func (api *API) scaling(w http.ResponseWriter, r *http.Request) {
	pool := r.PathValue("pool")
	if pool != "shared" && pool != "personal" {
		fail(w, ErrMissing)
		return
	}
	depth, err := api.Store.PoolDepth(r.Context(), pool)
	respond(w, http.StatusOK, map[string]int{"queued": depth}, err)
}

func (api *API) benchmarks(w http.ResponseWriter, r *http.Request) {
	list, err := api.Store.Benchmarks(r.Context())
	respond(w, http.StatusOK, list, err)
}

func (api *API) upstream(r *http.Request, address string, output any) error {
	request, err := http.NewRequestWithContext(r.Context(), http.MethodGet, address, nil)
	if err != nil {
		return err
	}
	response, err := api.HTTP.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("upstream status %d", response.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(response.Body, 2<<20)).Decode(output)
}

func (api *API) trace(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("trace")
	if !validObservationID(id) {
		fail(w, ErrMissing)
		return
	}
	experiment := r.PathValue("id")
	actor, _, err := api.user(r)
	if err == nil {
		err = api.Store.CanReadTrace(r.Context(), experiment, id, actor)
	}
	if err != nil {
		fail(w, err)
		return
	}
	if !api.rate(w, r, requestIP(r), "inspect_trace", 30) {
		return
	}
	events, err := api.Store.traceEvents(r.Context(), experiment, id)
	if err != nil {
		fail(w, err)
		return
	}
	var job *jobResult
	for _, event := range events {
		switch event.Kind {
		case "JOB_ASSIGNED", "JOB_RECLAIMED", "LEASE_EXPIRED", "JOB_COMPLETED", "JOB_FAILED":
			results, lookupErr := api.Store.jobResults(r.Context(), experiment, event.RunID, actor, event.Resource)
			if lookupErr == nil && len(results) > 0 {
				job = &results[0]
			}
		}
		if job != nil {
			break
		}
	}
	var source tempoTrace
	traceAvailable := api.Tempo != "" && api.upstream(r, api.Tempo+"/api/traces/"+id, &source) == nil
	logs, logsAvailable := api.observationLogs(r, "trace", id)
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "spans": source.curate(),
		"traceAvailable": traceAvailable, "events": events, "logs": logs, "logsAvailable": logsAvailable, "job": job})
}

func (api *API) status(w http.ResponseWriter, r *http.Request) {
	shared, personal := api.Cluster.Scale("shared"), api.Cluster.Scale("personal")
	var ready *int
	if shared.Available && personal.Available {
		sum := shared.Ready + personal.Ready
		ready = &sum
	}
	var p95 *float64
	var data struct {
		Data struct {
			Result []struct {
				Value []any `json:"value"`
			} `json:"result"`
		} `json:"data"`
	}
	query := `histogram_quantile(0.95,sum by(le)(rate(atlas_http_request_duration_seconds_bucket{route=~".* /api/.*"}[5m])))`
	if api.Prometheus != "" && api.upstream(r, api.Prometheus+"/api/v1/query?query="+url.QueryEscape(query), &data) == nil && len(data.Data.Result) > 0 {
		values := data.Data.Result[0].Value
		if len(values) == 2 {
			if raw, ok := values[1].(string); ok {
				if value, err := strconv.ParseFloat(raw, 64); err == nil && value >= 0 && value < 30 {
					result := value * 1000
					p95 = &result
				}
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"online": api.Store.DB.Ping(r.Context()) == nil, "readyWorkers": ready, "p95Ms": p95})
}

func (api *API) webVitals(w http.ResponseWriter, r *http.Request) {
	if !api.checkOrigin(w, r) || !api.rate(w, r, requestIP(r), "web_vitals", 120) {
		return
	}
	var value struct {
		Name  string  `json:"name"`
		Value float64 `json:"value"`
	}
	if !decode(w, r, &value) {
		return
	}
	switch value.Name {
	case "CLS", "LCP", "INP", "TTFB":
		if value.Value >= 0 && value.Value <= 120000 {
			api.Vitals.WithLabelValues(value.Name).Observe(value.Value)
			empty(w, r)
			return
		}
	}
	fail(w, ErrInvalid)
}
