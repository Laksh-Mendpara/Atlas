package atlas

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"atlas/internal/telemetry"
	"github.com/jackc/pgx/v5"
)

type publicMetric struct {
	key        string
	expression string
}

var runtimeMetrics = []publicMetric{
	{"queued", `sum(atlas_jobs_queued{pool="shared"})`},
	{"running", `sum(atlas_jobs_running{pool="shared"})`},
	{"completed", `sum(atlas_jobs_completed{pool="shared"})`},
	{"retries", `sum(atlas_job_retries{pool="shared"})`},
	{"expired", `sum(atlas_lease_expirations{pool="shared"})`},
	{"desired", `max by(pool)(atlas_kubernetes_desired_replicas)`},
	{"ready", `max by(pool)(atlas_kubernetes_ready_replicas)`},
	{"heartbeats", `max by(pool)(atlas_workers_ready)`},
	{"pending", `sum by(pool)(atlas_worker_pending_pods)`},
	{"restarts", `sum by(pool)(atlas_worker_container_restarts)`},
	{"cpu", `sum by(pool)(atlas_worker_cpu_cores)`},
	{"memory", `sum by(pool)(atlas_worker_memory_bytes) / 1048576`},
	{"requests", `sum(rate(atlas_http_request_duration_seconds_count{route=~".* /api/.*"}[5m]))`},
	{"errors", `sum(rate(atlas_http_request_duration_seconds_count{route=~".* /api/.*",status=~"5.."}[5m])) or (0 * sum(rate(atlas_http_request_duration_seconds_count{route=~".* /api/.*"}[5m])))`},
	{"p50", apiLatencyQuantile("0.5")},
	{"p95", apiLatencyQuantile("0.95")},
	{"p99", apiLatencyQuantile("0.99")},
	{"dispatch", `1000 * histogram_quantile(0.95, sum by(le)(rate(atlas_queue_to_claim_seconds_bucket{pool="shared"}[5m])))`},
	{"claim_rate", `sum(rate(atlas_actions_total{action="claim",outcome="ok"}[5m]))`},
	{"completion_reports", `sum(rate(atlas_actions_total{action="complete",outcome="ok"}[5m]))`},
	{"stale", `sum(increase(atlas_actions_total{action="complete",outcome="stale"}[5m])) or (0 * sum(rate(atlas_actions_total{action="complete",outcome="ok"}[5m])))`},
}

func apiLatencyQuantile(quantile string) string {
	return `1000 * histogram_quantile(` + quantile + `,sum by(le)(rate(atlas_http_request_duration_seconds_bucket{route=~".* /api/.*"}[5m])))`
}

type metricSeries struct {
	Metric string       `json:"metric"`
	Pool   string       `json:"pool,omitempty"`
	Points [][2]float64 `json:"points"`
}

func (api *API) runtimeHistory(w http.ResponseWriter, r *http.Request) {
	span, step := 15*time.Minute, 10*time.Second
	switch r.URL.Query().Get("range") {
	case "", "15m":
	case "1h":
		span, step = time.Hour, 30*time.Second
	case "6h":
		span, step = 6*time.Hour, 2*time.Minute
	default:
		fail(w, ErrInvalid)
		return
	}
	if !api.rate(w, r, requestIP(r), "runtime_metrics", 24) {
		return
	}
	end := time.Now().UTC().Truncate(step)
	start := end.Add(-span)
	args := url.Values{
		"start":   {strconv.FormatInt(start.Unix(), 10)},
		"end":     {strconv.FormatInt(end.Unix(), 10)},
		"step":    {strconv.Itoa(int(step.Seconds()))},
		"timeout": {"3s"},
	}
	expressions := make([]string, 0, len(runtimeMetrics))
	allowed := make(map[string]bool, len(runtimeMetrics))
	for _, metric := range runtimeMetrics {
		expressions = append(expressions, `label_replace((`+metric.expression+`), "atlas_view", "`+metric.key+`", "__name__", ".*")`)
		allowed[metric.key] = true
	}
	args.Set("query", strings.Join(expressions, " or "))
	var response struct {
		Status string `json:"status"`
		Data   struct {
			Result []struct {
				Metric map[string]string   `json:"metric"`
				Values [][]json.RawMessage `json:"values"`
			} `json:"result"`
		} `json:"data"`
	}
	if api.Prometheus == "" || api.upstream(r, api.Prometheus+"/api/v1/query_range?"+args.Encode(), &response) != nil || response.Status != "success" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"message": "Prometheus history is temporarily unavailable."})
		return
	}
	series := []metricSeries{}
	for _, result := range response.Data.Result {
		key, pool := result.Metric["atlas_view"], result.Metric["pool"]
		if !allowed[key] || pool != "" && pool != "shared" && pool != "personal" {
			continue
		}
		item := metricSeries{Metric: key, Pool: pool, Points: [][2]float64{}}
		for _, value := range result.Values {
			if len(value) != 2 {
				continue
			}
			var timestamp float64
			var raw string
			if json.Unmarshal(value[0], &timestamp) != nil || json.Unmarshal(value[1], &raw) != nil {
				continue
			}
			number, err := strconv.ParseFloat(raw, 64)
			if err == nil && !math.IsNaN(number) && !math.IsInf(number, 0) {
				item.Points = append(item.Points, [2]float64{timestamp, number})
			}
		}
		series = append(series, item)
	}
	writeJSON(w, http.StatusOK, map[string]any{"start": start.Unix(), "end": end.Unix(), "step": int(step.Seconds()), "series": series})
}

type runTimings struct {
	Attempts      int      `json:"attempts"`
	RetriedJobs   int      `json:"retriedJobs"`
	ExpiredLeases int      `json:"expiredLeases"`
	TracedJobs    int      `json:"tracedJobs"`
	P50MS         *float64 `json:"p50Ms"`
	P95MS         *float64 `json:"p95Ms"`
	P99MS         *float64 `json:"p99Ms"`
}

func (store Store) runTimings(ctx context.Context, run string) (runTimings, error) {
	var totals runTimings
	err := store.DB.QueryRow(ctx, `
		SELECT coalesce(sum(epoch),0), count(*) FILTER(WHERE epoch>1),
		 (SELECT count(*) FROM job_attempts a JOIN jobs j ON a.job_id=j.id WHERE j.run_id=$1 AND a.status='expired'),
		 count(*) FILTER(WHERE trace_context<>''),
		 percentile_cont(.5) WITHIN GROUP(ORDER BY extract(epoch FROM first_claimed_at-submitted_at)*1000),
		 percentile_cont(.95) WITHIN GROUP(ORDER BY extract(epoch FROM first_claimed_at-submitted_at)*1000),
		 percentile_cont(.99) WITHIN GROUP(ORDER BY extract(epoch FROM first_claimed_at-submitted_at)*1000)
		FROM jobs WHERE run_id=$1`, run).Scan(&totals.Attempts, &totals.RetriedJobs, &totals.ExpiredLeases, &totals.TracedJobs, &totals.P50MS, &totals.P95MS, &totals.P99MS)
	return totals, err
}

func validObservationID(value string) bool {
	_, err := hex.DecodeString(value)
	return len(value) == 32 && err == nil && strings.ToLower(value) == value
}

type runReference struct {
	ID        string    `json:"id"`
	At        time.Time `json:"at"`
	Submitted int       `json:"submitted"`
}

func (store Store) runHistory(ctx context.Context, experiment string) ([]runReference, error) {
	result := []runReference{}
	rows, err := store.DB.Query(ctx, `
		SELECT id,created_at,submitted FROM runs WHERE experiment_id=$1 AND NOT benchmark
		ORDER BY created_at DESC LIMIT 20`, experiment)
	if err != nil {
		return result, err
	}
	defer rows.Close()
	for rows.Next() {
		var run runReference
		if err = rows.Scan(&run.ID, &run.At, &run.Submitted); err != nil {
			return result, err
		}
		result = append(result, run)
	}
	return result, rows.Err()
}

func (store Store) historicalSnapshot(ctx context.Context, experiment, run, pool string) (Snapshot, error) {
	snapshot := Snapshot{ID: experiment, RunID: run, Pool: pool}
	err := store.DB.QueryRow(ctx, `
		SELECT r.submitted,count(j.id) FILTER(WHERE j.status='queued'),count(j.id) FILTER(WHERE j.status='running'),
			count(j.id) FILTER(WHERE j.status='completed'),count(j.id) FILTER(WHERE j.status='failed'),
			(SELECT extract(epoch FROM f.first_reclaimed_at-f.delivered_at)::float8*1000 FROM fault_commands f
			 WHERE f.run_id=r.id AND f.kind='crash' ORDER BY f.created_at DESC LIMIT 1),
			(SELECT count(*) FROM (
				SELECT a.job_id FROM job_attempts a JOIN jobs completed ON completed.id=a.job_id
				WHERE completed.run_id=$2 AND a.status='completed' GROUP BY a.job_id HAVING count(*)>1
			) duplicate)
		FROM runs r LEFT JOIN jobs j ON j.run_id=r.id
		WHERE r.experiment_id=$1 AND r.id=$2 AND NOT r.benchmark GROUP BY r.id`, experiment, run).
		Scan(&snapshot.Submitted, &snapshot.Queued, &snapshot.Running, &snapshot.Completed, &snapshot.Failed, &snapshot.RecoveryMS, &snapshot.DuplicateCommits)
	if errors.Is(err, pgx.ErrNoRows) {
		return snapshot, ErrMissing
	}
	snapshot.Unaccounted = snapshot.Submitted - snapshot.Queued - snapshot.Running - snapshot.Completed - snapshot.Failed
	return snapshot, err
}

func (api *API) inspectRun(w http.ResponseWriter, r *http.Request) {
	actor, _, err := api.user(r)
	if err != nil {
		fail(w, err)
		return
	}
	snapshot, err := api.state(r, actor)
	if err != nil {
		fail(w, err)
		return
	}
	if !api.rate(w, r, requestIP(r), "inspect_run", 24) {
		return
	}
	recent, err := api.Store.runHistory(r.Context(), snapshot.ID)
	if err != nil {
		fail(w, err)
		return
	}
	if run := r.URL.Query().Get("run"); run != "" {
		if !validObservationID(run) {
			fail(w, ErrInvalid)
			return
		}
		if run != snapshot.RunID {
			snapshot, err = api.Store.historicalSnapshot(r.Context(), snapshot.ID, run, snapshot.Pool)
			if err != nil {
				fail(w, err)
				return
			}
		}
	}
	events := []Event{}
	var timings runTimings
	var logs []observationLog
	var logsAvailable bool
	if snapshot.RunID != "" {
		events, err = api.Store.observationEvents(r.Context(), `
			SELECT cursor,coalesce(run_id,''),actor,kind,resource,message,trace_id,occurred_at
			FROM events WHERE experiment_id=$1 AND run_id=$2 ORDER BY cursor LIMIT 1500`, snapshot.ID, snapshot.RunID)
		if err == nil {
			timings, err = api.Store.runTimings(r.Context(), snapshot.RunID)
		}
		if err != nil {
			fail(w, err)
			return
		}
		logs, logsAvailable = api.observationLogs(r, "run", snapshot.RunID)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"snapshot": snapshot, "events": events, "timing": timings, "recentRuns": recent,
		"logs": logs, "logsAvailable": logsAvailable,
	})
}

type observationLog struct {
	At      time.Time `json:"at"`
	Event   string    `json:"event"`
	Service string    `json:"service"`
	TraceID string    `json:"traceId,omitempty"`
	RunID   string    `json:"runId"`
	JobID   string    `json:"jobId,omitempty"`
	Attempt int       `json:"attempt,omitempty"`
}

func (api *API) observationLogs(r *http.Request, filter, id string) ([]observationLog, bool) {
	logs := []observationLog{}
	if api.Loki == "" || !validObservationID(id) || (filter != "run" && filter != "trace") {
		return logs, false
	}
	query := `{k8s_namespace_name="atlas", k8s_container_name=~"server|worker"} |= "atlas_observation" |= "` + id + `" | json | atlas_observation="true" | ` + filter + `_id="` + id + `"`
	if filter == "run" {
		query += ` | event=~"batch_queued|worker_crash_requested|worker_crash|worker_slowdown|lease_expired"`
	}
	args := url.Values{"query": {query}, "since": {"48h"}, "limit": {"200"}}
	var response struct {
		Status string `json:"status"`
		Data   struct {
			Result []struct {
				Values [][]json.RawMessage `json:"values"`
			} `json:"result"`
		} `json:"data"`
	}
	if api.upstream(r, api.Loki+"/loki/api/v1/query_range?"+args.Encode(), &response) != nil || response.Status != "success" {
		return logs, false
	}
	for _, stream := range response.Data.Result {
		for _, pair := range stream.Values {
			if len(pair) < 2 {
				continue
			}
			var timestamp, line string
			var item telemetry.Observation
			if json.Unmarshal(pair[0], &timestamp) != nil || json.Unmarshal(pair[1], &line) != nil || json.Unmarshal([]byte(line), &item) != nil {
				continue
			}
			nano, err := strconv.ParseInt(timestamp, 10, 64)
			if err != nil || !item.Visible || !validObservationID(item.Run) ||
				(filter == "run" && item.Run != id) || (filter == "trace" && item.Trace != id) {
				continue
			}
			if (item.Service != "scheduler" && item.Service != "worker") || !telemetry.VisibleEvent(item.Event) {
				continue
			}
			entry := observationLog{At: time.Unix(0, nano).UTC(), Event: item.Event, Service: item.Service, RunID: item.Run, Attempt: item.Attempt}
			if validObservationID(item.Trace) {
				entry.TraceID = item.Trace
			}
			if validObservationID(item.Job) {
				entry.JobID = item.Job
			}
			logs = append(logs, entry)
		}
	}
	sort.SliceStable(logs, func(i, j int) bool { return logs[i].At.After(logs[j].At) })
	return logs, true
}

func (store Store) traceEvents(ctx context.Context, experiment, traceID string) ([]Event, error) {
	return store.observationEvents(ctx, `
		SELECT cursor,coalesce(run_id,''),actor,kind,resource,message,trace_id,occurred_at
		FROM events WHERE experiment_id=$1 AND trace_id=$2 ORDER BY cursor LIMIT 150`, experiment, traceID)
}

func (store Store) observationEvents(ctx context.Context, query string, args ...any) ([]Event, error) {
	events := []Event{}
	rows, err := store.DB.Query(ctx, query, args...)
	if err != nil {
		return events, err
	}
	defer rows.Close()
	for rows.Next() {
		var event Event
		if err = rows.Scan(&event.Cursor, &event.RunID, &event.Actor, &event.Kind, &event.Resource, &event.Message, &event.TraceID, &event.At); err != nil {
			return events, err
		}
		events = append(events, event)
	}
	return events, rows.Err()
}
