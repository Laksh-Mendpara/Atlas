package atlas

import (
	"context"
	"math"
	"time"
)

type Benchmark struct {
	ID               string    `json:"id"`
	Commit           string    `json:"commit"`
	Machine          string    `json:"machine"`
	Workers          int       `json:"workers"`
	Kind             string    `json:"kind"`
	Intensity        string    `json:"intensity"`
	Submitted        int       `json:"submitted"`
	Completed        int       `json:"completed"`
	Failed           int       `json:"failed"`
	Lost             int       `json:"lost"`
	DuplicateCommits int       `json:"duplicateCommits"`
	DurationSeconds  float64   `json:"durationSeconds"`
	Throughput       float64   `json:"throughput"`
	P50MS            float64   `json:"p50Ms"`
	P95MS            float64   `json:"p95Ms"`
	P99MS            float64   `json:"p99Ms"`
	RecoveryMS       *float64  `json:"recoveryMs"`
	MeasuredAt       time.Time `json:"measuredAt"`
}

func (report Benchmark) Valid() bool {
	if len(report.ID) != 32 || len(report.Commit) < 7 || len(report.Commit) > 64 ||
		report.Machine == "" || len(report.Machine) > 200 || report.MeasuredAt.IsZero() ||
		report.Workers < 1 || report.Workers > 10 || report.Submitted < 1 || report.Submitted > BenchmarkJobLimit ||
		report.Completed < 0 || report.Failed < 0 || report.Lost < 0 || report.DuplicateCommits < 0 ||
		report.Completed+report.Failed+report.Lost != report.Submitted || report.DurationSeconds <= 0 ||
		report.P50MS > report.P95MS || report.P95MS > report.P99MS {
		return false
	}
	work := Submission{Kind: report.Kind, Intensity: report.Intensity, Count: report.Submitted}
	if !work.Validate(true) {
		return false
	}
	values := []float64{report.DurationSeconds, report.Throughput, report.P50MS, report.P95MS, report.P99MS}
	if report.RecoveryMS != nil {
		values = append(values, *report.RecoveryMS)
	}
	for _, value := range values {
		if math.IsNaN(value) || math.IsInf(value, 0) || value < 0 {
			return false
		}
	}
	return true
}

func (store Store) Measure(ctx context.Context, run, commit, machine string, workers int) (Benchmark, error) {
	report := Benchmark{ID: run, Commit: commit, Machine: machine, Workers: workers, MeasuredAt: time.Now().UTC()}
	err := store.DB.QueryRow(ctx, `
		SELECT r.submitted,min(j.kind),min(j.intensity),
		       count(*) FILTER (WHERE j.status='completed'),count(*) FILTER (WHERE j.status='failed'),
		       greatest(0.001,extract(epoch FROM coalesce(max(j.finished_at),clock_timestamp())-r.created_at)),
		       coalesce(percentile_cont(0.5) WITHIN GROUP(ORDER BY extract(epoch FROM j.first_claimed_at-j.submitted_at)*1000),0),
		       coalesce(percentile_cont(0.95) WITHIN GROUP(ORDER BY extract(epoch FROM j.first_claimed_at-j.submitted_at)*1000),0),
		       coalesce(percentile_cont(0.99) WITHIN GROUP(ORDER BY extract(epoch FROM j.first_claimed_at-j.submitted_at)*1000),0),
		       (SELECT extract(epoch FROM f.first_reclaimed_at-f.delivered_at)*1000 FROM fault_commands f
		        WHERE f.run_id=r.id AND f.kind='crash' ORDER BY f.created_at DESC LIMIT 1),
		       (SELECT count(*) FROM (
		          SELECT a.job_id FROM job_attempts a JOIN jobs b ON b.id=a.job_id WHERE b.run_id=r.id AND a.status='completed'
		          GROUP BY a.job_id HAVING count(*)>1
		       ) duplicate)
		FROM runs r JOIN jobs j ON j.run_id=r.id WHERE r.id=$1 AND r.benchmark GROUP BY r.id`, run).
		Scan(&report.Submitted, &report.Kind, &report.Intensity, &report.Completed, &report.Failed, &report.DurationSeconds,
			&report.P50MS, &report.P95MS, &report.P99MS, &report.RecoveryMS, &report.DuplicateCommits)
	report.Lost = report.Submitted - report.Completed - report.Failed
	report.Throughput = float64(report.Completed) / max(.001, report.DurationSeconds)
	return report, err
}
