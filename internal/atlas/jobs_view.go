package atlas

import (
	"context"
	"net/http"
	"time"
)

type jobResult struct {
	ID          string          `json:"id"`
	Kind        string          `json:"kind"`
	Intensity   string          `json:"intensity"`
	Seed        int64           `json:"seed"`
	Paced       bool            `json:"paced"`
	Status      string          `json:"status"`
	Attempts    int             `json:"attempts"`
	TraceID     string          `json:"traceId,omitempty"`
	Result      *string         `json:"result,omitempty"`
	Mine        bool            `json:"mine,omitempty"`
	SubmittedAt time.Time       `json:"submittedAt"`
	FinishedAt  *time.Time      `json:"finishedAt,omitempty"`
	Assignments []jobAssignment `json:"assignments"`
}

type jobAssignment struct {
	Attempt    int        `json:"attempt"`
	WorkerID   string     `json:"workerId"`
	Pod        string     `json:"pod"`
	Status     string     `json:"status"`
	StartedAt  time.Time  `json:"startedAt"`
	FinishedAt *time.Time `json:"finishedAt,omitempty"`
	CrashID    *string    `json:"crashId,omitempty"`
	CrashAt    *time.Time `json:"crashAt,omitempty"`
}

func (store Store) jobResults(ctx context.Context, experiment, run string, actor Actor, selectedJob ...string) ([]jobResult, error) {
	jobs := []jobResult{}
	if _, err := experimentPool(ctx, store.DB, experiment, actor); err != nil {
		return jobs, err
	}
	var jobID string
	if len(selectedJob) > 0 {
		jobID = selectedJob[0]
	}
	rows, err := store.DB.Query(ctx, `
		SELECT j.id,j.kind,j.intensity,j.seed,j.paced,j.status,j.epoch,j.trace_context,j.result,
		       j.submitted_at,j.finished_at,coalesce(j.submitted_by=$4,false),
		       coalesce((SELECT jsonb_agg(jsonb_build_object(
		         'attempt',a.epoch,'workerId',a.worker_id,'pod',w.pod_name,'status',a.status,
		         'startedAt',a.started_at,'finishedAt',a.finished_at,'crashId',a.crash_id,'crashAt',f.delivered_at
		       ) ORDER BY a.epoch) FROM job_attempts a JOIN workers w ON w.id=a.worker_id
		        LEFT JOIN fault_commands f ON f.id=a.crash_id WHERE a.job_id=j.id),'[]'::jsonb)
		FROM jobs j JOIN runs r ON r.id=j.run_id
		WHERE r.id=$1 AND r.experiment_id=$2 AND NOT r.benchmark AND ($5='' OR j.id=$5)
		ORDER BY j.submitted_at,j.id LIMIT $3`, run, experiment, PublicJobLimit, actor.ID, jobID)
	if err != nil {
		return jobs, err
	}
	defer rows.Close()
	for rows.Next() {
		var job jobResult
		var traceContext string
		if err := rows.Scan(&job.ID, &job.Kind, &job.Intensity, &job.Seed, &job.Paced, &job.Status,
			&job.Attempts, &traceContext, &job.Result, &job.SubmittedAt, &job.FinishedAt, &job.Mine, &job.Assignments); err != nil {
			return jobs, err
		}
		job.TraceID = contextTraceID(traceContext)
		jobs = append(jobs, job)
	}
	if err := rows.Err(); err != nil {
		return jobs, err
	}
	if len(jobs) == 0 {
		return jobs, ErrMissing
	}
	return jobs, nil
}

func (api *API) jobs(w http.ResponseWriter, r *http.Request) {
	run := r.URL.Query().Get("run")
	if !validObservationID(run) {
		fail(w, ErrInvalid)
		return
	}
	actor, _, err := api.user(r)
	if err != nil {
		fail(w, err)
		return
	}
	if !api.rate(w, r, requestIP(r), "job_results", 24) {
		return
	}
	jobs, err := api.Store.jobResults(r.Context(), r.PathValue("id"), run, actor)
	respond(w, http.StatusOK, map[string]any{"jobs": jobs}, err)
}
