package atlas

import (
	"context"
	"sort"
	"strconv"
	"time"

	"github.com/prometheus/client_golang/prometheus"
)

var poolMetrics = map[string]*prometheus.Desc{
	"cpu":              poolMetric("atlas_worker_cpu_cores", "CPU consumption of worker pods."),
	"memory":           poolMetric("atlas_worker_memory_bytes", "Memory consumption of worker pods."),
	"pending":          poolMetric("atlas_worker_pending_pods", "Pending worker pods."),
	"restarts":         poolMetric("atlas_worker_container_restarts", "Restart count across current worker pods."),
	"queued":           poolMetric("atlas_jobs_queued", "Queued jobs."),
	"running":          poolMetric("atlas_jobs_running", "Running jobs."),
	"completed":        poolMetric("atlas_jobs_completed", "Completed jobs in the current run."),
	"ready":            poolMetric("atlas_workers_ready", "Workers registered and heartbeating."),
	"desired_replicas": poolMetric("atlas_kubernetes_desired_replicas", "Desired Deployment replicas."),
	"ready_replicas":   poolMetric("atlas_kubernetes_ready_replicas", "Ready Deployment replicas."),
	"expired":          poolMetric("atlas_lease_expirations", "Expired leases in the current run."),
	"retries":          poolMetric("atlas_job_retries", "Retried jobs in the current run."),
}

func poolMetric(name, help string) *prometheus.Desc {
	return prometheus.NewDesc(name, help, []string{"pool"}, nil)
}

type stateCollector struct{ api *API }

func (collector *stateCollector) Describe(ch chan<- *prometheus.Desc) {
	for _, description := range poolMetrics {
		ch <- description
	}
}

func (collector *stateCollector) Collect(ch chan<- prometheus.Metric) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	for _, pool := range []string{"shared", "personal"} {
		if scale := collector.api.Cluster.Scale(pool); scale.Available {
			ch <- prometheus.MustNewConstMetric(poolMetrics["desired_replicas"], prometheus.GaugeValue, float64(scale.Desired), pool)
			ch <- prometheus.MustNewConstMetric(poolMetrics["ready_replicas"], prometheus.GaugeValue, float64(scale.Ready), pool)
		}
		var queued, running, completed, expired, retries float64
		err := collector.api.Store.DB.QueryRow(ctx, `
			SELECT count(j.id) FILTER(WHERE j.status='queued'), count(j.id) FILTER(WHERE j.status='running'),
			  count(j.id) FILTER(WHERE j.status='completed'),
			  (SELECT count(*) FROM job_attempts a JOIN jobs b ON b.id=a.job_id WHERE b.run_id=p.run_id AND a.status='expired'),
			  count(j.id) FILTER(WHERE j.epoch>1)
			FROM pools p LEFT JOIN jobs j ON j.run_id=p.run_id WHERE p.name=$1 GROUP BY p.run_id`, pool).
			Scan(&queued, &running, &completed, &expired, &retries)
		if err == nil {
			for metric, value := range map[string]float64{"queued": queued, "running": running, "completed": completed, "expired": expired, "retries": retries} {
				ch <- prometheus.MustNewConstMetric(poolMetrics[metric], prometheus.GaugeValue, value, pool)
			}
		}
		if ready, err := collector.api.Store.PoolReady(ctx, pool); err == nil {
			ch <- prometheus.MustNewConstMetric(poolMetrics["ready"], prometheus.GaugeValue, float64(ready), pool)
		}
	}
	for pool, usage := range collector.api.Cluster.WorkerUsage(ctx) {
		ch <- prometheus.MustNewConstMetric(poolMetrics["pending"], prometheus.GaugeValue, usage.Pending, pool)
		ch <- prometheus.MustNewConstMetric(poolMetrics["restarts"], prometheus.GaugeValue, usage.Restarts, pool)
		if usage.HasUsage {
			ch <- prometheus.MustNewConstMetric(poolMetrics["cpu"], prometheus.GaugeValue, usage.CPU, pool)
			ch <- prometheus.MustNewConstMetric(poolMetrics["memory"], prometheus.GaugeValue, usage.Memory, pool)
		}
	}
}

type tempoAttribute struct {
	Key   string `json:"key"`
	Value struct {
		Text string `json:"stringValue"`
		Int  string `json:"intValue"`
	} `json:"value"`
}

type tempoSpan struct {
	Name       string           `json:"name"`
	SpanID     string           `json:"spanId"`
	ParentID   string           `json:"parentSpanId"`
	Start      string           `json:"startTimeUnixNano"`
	End        string           `json:"endTimeUnixNano"`
	Attributes []tempoAttribute `json:"attributes"`
	Status     struct {
		Code string `json:"code"`
	} `json:"status"`
}

type tempoBatch struct {
	Resource struct {
		Attributes []tempoAttribute `json:"attributes"`
	} `json:"resource"`
	ScopeSpans []struct {
		Spans []tempoSpan `json:"spans"`
	} `json:"scopeSpans"`
}

type tempoTrace struct {
	Batches       []tempoBatch `json:"batches"`
	ResourceSpans []tempoBatch `json:"resourceSpans"`
}

type traceSegment struct {
	Name       string  `json:"name"`
	ID         string  `json:"id"`
	ParentID   string  `json:"parentId,omitempty"`
	Service    string  `json:"service"`
	JobID      string  `json:"jobId,omitempty"`
	Attempt    int     `json:"attempt,omitempty"`
	Error      bool    `json:"error,omitempty"`
	OffsetMS   float64 `json:"offsetMs"`
	DurationMS float64 `json:"durationMs"`
	start      int64
}

func (result tempoTrace) curate() []traceSegment {
	segments := []traceSegment{}
	for _, batch := range append(result.Batches, result.ResourceSpans...) {
		service := "ATLAS"
		for _, field := range batch.Resource.Attributes {
			if field.Key == "service.name" && (field.Value.Text == "atlas-server" || field.Value.Text == "atlas-worker") {
				service = field.Value.Text
			}
		}
		for _, scope := range batch.ScopeSpans {
			for _, span := range scope.Spans {
				switch span.Name {
				case "POST /api/experiments/{id}/jobs", "POST /internal/jobs/{id}/complete", "postgres.submit_jobs",
					"scheduler.claim", "scheduler.lease_expired", "worker.execute", "postgres.commit_result":
				default:
					continue
				}
				start, startErr := strconv.ParseInt(span.Start, 10, 64)
				end, endErr := strconv.ParseInt(span.End, 10, 64)
				if startErr != nil || endErr != nil || end < start {
					continue
				}
				segment := traceSegment{Name: span.Name, ID: span.SpanID, ParentID: span.ParentID, Service: service,
					Error: span.Status.Code == "STATUS_CODE_ERROR", DurationMS: float64(end-start) / 1e6, start: start}
				for _, field := range span.Attributes {
					if field.Key == "atlas.job_id" && validObservationID(field.Value.Text) {
						segment.JobID = field.Value.Text
					}
					if field.Key == "atlas.attempt" {
						segment.Attempt, _ = strconv.Atoi(field.Value.Int)
					}
				}
				segments = append(segments, segment)
			}
		}
	}
	sort.SliceStable(segments, func(left, right int) bool { return segments[left].start < segments[right].start })
	for index := range segments {
		segments[index].OffsetMS = float64(segments[index].start-segments[0].start) / 1e6
	}
	return segments
}
