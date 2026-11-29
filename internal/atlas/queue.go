package atlas

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"atlas/internal/telemetry"
	"github.com/jackc/pgx/v5"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	oteltrace "go.opentelemetry.io/otel/trace"
)

func (store Store) Submit(ctx context.Context, actor Actor, experiment, key, traceContext, traceID string, request Submission, benchmark bool) (string, error) {
	if !request.Validate(benchmark) {
		return "", ErrInvalid
	}
	requestJSON, _ := json.Marshal(request)
	fingerprint := digest(string(requestJSON))
	tx, err := store.DB.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	pool, err := experimentPool(ctx, tx, experiment, actor)
	if err != nil {
		return "", err
	}
	var active *string
	if err = tx.QueryRow(ctx, "SELECT run_id FROM pools WHERE name=$1 FOR UPDATE", pool).Scan(&active); err != nil {
		return "", err
	}
	previous, err := idempotent(ctx, tx, actor.ID, experiment, key, fingerprint)
	if err != nil || previous != "" {
		return previous, err
	}

	var run string
	total := 0
	if active != nil {
		var ownerExperiment string
		var occupied bool
		err = tx.QueryRow(ctx, `
			SELECT experiment_id, submitted,
				EXISTS(SELECT 1 FROM jobs WHERE run_id=r.id AND status IN ('queued','running')) OR
				EXISTS(SELECT 1 FROM fault_commands WHERE run_id=r.id AND expires_at>clock_timestamp())
			FROM runs r WHERE id=$1`, *active).Scan(&ownerExperiment, &total, &occupied)
		if err != nil {
			return "", err
		}
		if occupied {
			if ownerExperiment != experiment || pool == "personal" || benchmark {
				return "", ErrPoolBusy
			}
			run = *active
		}
	}
	if run == "" {
		run, total = NewID(), 0
		if _, err = tx.Exec(ctx, "INSERT INTO runs(id,experiment_id,benchmark) VALUES($1,$2,$3)", run, experiment, benchmark); err != nil {
			return "", err
		}
		if _, err = tx.Exec(ctx, "UPDATE pools SET run_id=$2 WHERE name=$1", pool, run); err != nil {
			return "", err
		}
	}

	limit := PublicJobLimit
	if benchmark {
		limit = BenchmarkJobLimit
	}
	if total+request.Count > limit {
		return "", ErrLimit
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO jobs(id,run_id,kind,intensity,seed,paced,trace_context,submitted_by)
		SELECT replace(gen_random_uuid()::text,'-',''),$1,$2,$3,(random()*2147483647)::bigint,$4,
			CASE WHEN g=1 THEN $6 ELSE '' END,$7
		FROM generate_series(1,$5::integer) g`, run, request.Kind, request.Intensity, request.Paced || request.Preset != "", request.Count, traceContext, actor.ID)
	if err != nil {
		return "", err
	}
	if _, err = tx.Exec(ctx, "UPDATE runs SET submitted=submitted+$2 WHERE id=$1", run, request.Count); err != nil {
		return "", err
	}
	if err = remember(ctx, tx, actor.ID, experiment, key, fingerprint, run); err != nil {
		return "", err
	}
	err = addEvent(ctx, tx, experiment, Event{RunID: run, Actor: actor.Name, Kind: "JOBS_SUBMITTED", Resource: run,
		Message: fmt.Sprintf("Submitted %d %s jobs", request.Count, request.Kind), TraceID: traceID})
	if err != nil {
		return "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	if !benchmark {
		telemetry.Observe(ctx, "batch_queued", "scheduler", run, "", 0)
	}
	return run, nil
}

func idempotent(ctx context.Context, tx pgx.Tx, user, experiment, key, fingerprint string) (string, error) {
	var resource, previous string
	err := tx.QueryRow(ctx, "SELECT resource_id,fingerprint FROM idempotency_keys WHERE user_id=$1 AND experiment_id=$2 AND key=$3",
		user, experiment, key).Scan(&resource, &previous)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err == nil && previous != fingerprint {
		return "", ErrConflict
	}
	return resource, err
}

func remember(ctx context.Context, tx pgx.Tx, user, experiment, key, fingerprint, resource string) error {
	_, err := tx.Exec(ctx, "INSERT INTO idempotency_keys(user_id,experiment_id,key,fingerprint,resource_id) VALUES($1,$2,$3,$4,$5)",
		user, experiment, key, fingerprint, resource)
	return err
}

func (store Store) Register(ctx context.Context, worker Worker, pool string) error {
	if len(worker.ID) != 32 || worker.PodName == "" || len(worker.PodName) > 253 ||
		worker.PodUID == "" || len(worker.PodUID) > 80 || worker.Capacity < 1 || worker.Capacity > Capacity {
		return ErrInvalid
	}
	command, err := store.DB.Exec(ctx, `
		INSERT INTO workers(id,pool,pod_name,pod_uid,capacity,state) VALUES($1,$2,$3,$4,$5,'STARTING')
		ON CONFLICT(id) DO UPDATE SET id=excluded.id
		WHERE workers.pool=excluded.pool AND workers.pod_uid=excluded.pod_uid AND workers.state<>'DEAD'`,
		worker.ID, pool, worker.PodName, worker.PodUID, worker.Capacity)
	if err == nil && command.RowsAffected() == 0 {
		return ErrConflict
	}
	return err
}

func (store Store) Beat(ctx context.Context, pool string, request Heartbeat) (HeartbeatResult, error) {
	response := HeartbeatResult{Leases: []Lease{}}
	if len(request.Leases) > Capacity {
		return response, ErrInvalid
	}
	tx, err := store.DB.Begin(ctx)
	if err != nil {
		return response, err
	}
	defer tx.Rollback(ctx)
	var oldState, pod string
	err = tx.QueryRow(ctx, "SELECT state,pod_name FROM workers WHERE id=$1 AND pool=$2 FOR UPDATE", request.WorkerID, pool).Scan(&oldState, &pod)
	if errors.Is(err, pgx.ErrNoRows) || oldState == "DEAD" {
		return response, ErrStale
	}
	if err != nil {
		return response, err
	}
	state := "READY"
	if request.Draining || oldState == "DRAINING" {
		state = "DRAINING"
	}
	_, err = tx.Exec(ctx, "UPDATE workers SET state=$2,heartbeat_at=clock_timestamp() WHERE id=$1", request.WorkerID, state)
	if err != nil {
		return response, err
	}
	leases := append([]Lease{}, request.Leases...)
	// Every operation touching more than one lease locks jobs in a stable order.
	sortLeases(leases)
	for _, lease := range leases {
		tag, err := tx.Exec(ctx, `
			UPDATE jobs SET lease_until=least(clock_timestamp()+interval '5 seconds',attempt_deadline)
			WHERE id=$1 AND epoch=$2 AND worker_id=$3 AND status='running' AND lease_until>clock_timestamp()`,
			lease.ID, lease.Epoch, request.WorkerID)
		if err != nil {
			return response, err
		}
		if tag.RowsAffected() == 1 {
			response.Leases = append(response.Leases, lease)
		}
	}
	var run, experiment string
	err = tx.QueryRow(ctx, "SELECT r.id,r.experiment_id FROM pools p JOIN runs r ON r.id=p.run_id WHERE p.name=$1", pool).Scan(&run, &experiment)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return response, err
	}
	if state == "READY" && run != "" && len(response.Leases) > 0 {
		var command Command
		var firstDelivery bool
		err = tx.QueryRow(ctx, `
			WITH picked AS (
				SELECT id, delivered_at IS NULL AS first_delivery FROM fault_commands
				WHERE run_id=$1 AND (worker_id IS NULL OR worker_id=$2) AND expires_at>clock_timestamp()
				ORDER BY CASE kind WHEN 'crash' THEN 0 ELSE 1 END, created_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED
			)
			UPDATE fault_commands f SET worker_id=$2,delivered_at=coalesce(f.delivered_at,clock_timestamp())
			FROM picked WHERE f.id=picked.id RETURNING f.id,f.run_id,f.kind,f.expires_at,picked.first_delivery`,
			run, request.WorkerID).Scan(&command.ID, &command.RunID, &command.Kind, &command.Until, &firstDelivery)
		if err == nil {
			response.Command = &command
			if firstDelivery && command.Kind == "crash" {
				if _, err = tx.Exec(ctx, `UPDATE job_attempts a SET crash_id=$3
					FROM jobs j WHERE j.run_id=$1 AND j.status='running' AND j.worker_id=$2
						AND a.job_id=j.id AND a.epoch=j.epoch AND a.status='running'`, run, request.WorkerID, command.ID); err != nil {
					return response, err
				}
				if err = addEvent(ctx, tx, experiment, Event{RunID: run, Actor: "SCHEDULER", Kind: "WORKER_CRASH_SENT",
					Resource: request.WorkerID, Message: fmt.Sprintf("Sent crash to %s · %d active leases", pod, len(response.Leases))}); err != nil {
					return response, err
				}
			}
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return response, err
		}
	}
	if run != "" && state != oldState {
		if err = addEvent(ctx, tx, experiment, Event{RunID: run, Actor: "WORKER", Kind: "WORKER_" + state,
			Resource: request.WorkerID, Message: pod + " entered " + state}); err != nil {
			return response, err
		}
	}
	return response, tx.Commit(ctx)
}

func sortLeases(leases []Lease) {
	for index := 1; index < len(leases); index++ {
		for other := index; other > 0 && leases[other].ID < leases[other-1].ID; other-- {
			leases[other], leases[other-1] = leases[other-1], leases[other]
		}
	}
}

func (store Store) Claim(ctx context.Context, pool, workerID string, free int) ([]Job, error) {
	jobs := []Job{}
	if free < 1 || free > Capacity {
		return jobs, ErrInvalid
	}
	tx, err := store.DB.Begin(ctx)
	if err != nil {
		return jobs, err
	}
	defer tx.Rollback(ctx)
	var capacity int
	err = tx.QueryRow(ctx, `
		SELECT capacity FROM workers WHERE id=$1 AND pool=$2 AND state='READY'
		AND heartbeat_at>clock_timestamp()-interval '5 seconds' FOR UPDATE`, workerID, pool).Scan(&capacity)
	if errors.Is(err, pgx.ErrNoRows) {
		return jobs, ErrStale
	}
	if err != nil {
		return jobs, err
	}
	var active int
	var exiting bool
	if err = tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM jobs WHERE worker_id=$1 AND status='running'),
		EXISTS(SELECT 1 FROM fault_commands f JOIN pools p ON p.run_id=f.run_id
			WHERE p.name=$2 AND f.worker_id=$1 AND f.kind='crash' AND f.delivered_at IS NOT NULL)`,
		workerID, pool).Scan(&active, &exiting); err != nil {
		return jobs, err
	}
	free = min(free, capacity-active)
	if free <= 0 || exiting {
		return jobs, nil
	}
	rows, err := tx.Query(ctx, `
		WITH picked AS (
		    SELECT j.id FROM jobs j JOIN pools p ON p.run_id=j.run_id
		    WHERE p.name=$1 AND j.status='queued' ORDER BY j.submitted_at,j.id
		    LIMIT $3 FOR UPDATE OF j SKIP LOCKED
		)
		UPDATE jobs j SET status='running',epoch=j.epoch+1,worker_id=$2,
			lease_until=clock_timestamp()+interval '5 seconds',attempt_deadline=clock_timestamp()+interval '30 seconds',
			first_claimed_at=coalesce(first_claimed_at,clock_timestamp())
		FROM picked WHERE j.id=picked.id
		RETURNING j.id,j.epoch,j.run_id,j.kind,j.intensity,j.seed,j.paced,j.trace_context,j.lease_until,extract(epoch FROM j.first_claimed_at-j.submitted_at)::float8`, pool, workerID, free)
	if err != nil {
		return jobs, err
	}
	for rows.Next() {
		var job Job
		if err = rows.Scan(&job.ID, &job.Epoch, &job.RunID, &job.Kind, &job.Intensity, &job.Seed, &job.Paced, &job.TraceContext, &job.LeaseUntil, &job.QueueSeconds); err != nil {
			rows.Close()
			return jobs, err
		}
		jobs = append(jobs, job)
	}
	if err = rows.Err(); err != nil {
		return jobs, err
	}
	type assignment struct {
		experiment string
		event      Event
	}
	var events []assignment
	for i := range jobs {
		job := &jobs[i]
		var experiment string
		var benchmark bool
		err = tx.QueryRow(ctx, `
			INSERT INTO job_attempts(job_id,epoch,worker_id) VALUES($1,$2,$3)
			RETURNING (SELECT experiment_id FROM runs WHERE id=$4), (SELECT benchmark FROM runs WHERE id=$4)`,
			job.ID, job.Epoch, workerID, job.RunID).Scan(&experiment, &benchmark)
		if err != nil {
			return jobs, err
		}
		if !benchmark {
			parent := telemetry.JobContext(ctx, job.TraceContext)
			var options []oteltrace.SpanStartOption
			if job.TraceContext == "" {
				options = append(options, oteltrace.WithNewRoot())
			}
			claimCtx, span := otel.Tracer("atlas-scheduler").Start(parent, "scheduler.claim", options...)
			span.SetAttributes(attribute.String("atlas.job_id", job.ID), attribute.Int("atlas.attempt", job.Epoch))
			defer span.End()
			if value := telemetry.ContextString(claimCtx); value != "" {
				job.TraceContext = value
				if _, err = tx.Exec(ctx, "UPDATE jobs SET trace_context=$2 WHERE id=$1", job.ID, value); err != nil {
					return jobs, err
				}
			}
		}
		kind := "JOB_ASSIGNED"
		if job.Epoch > 1 {
			kind = "JOB_RECLAIMED"
			_, err = tx.Exec(ctx, `
				UPDATE fault_commands f SET first_reclaimed_at=clock_timestamp()
				WHERE f.run_id=$1 AND f.kind='crash' AND f.delivered_at IS NOT NULL AND f.first_reclaimed_at IS NULL AND EXISTS
				  (SELECT 1 FROM job_attempts a WHERE a.job_id=$2 AND a.epoch=$3-1 AND a.crash_id=f.id AND a.status='expired')`,
				job.RunID, job.ID, job.Epoch)
			if err != nil {
				return jobs, err
			}
		}
		if !benchmark || job.Epoch > 1 {
			events = append(events, assignment{experiment, Event{RunID: job.RunID, Actor: "SCHEDULER", Kind: kind,
				Resource: job.ID, Message: fmt.Sprintf("Assigned job %s to worker %s · attempt %d", job.ID[:8], workerID[:8], job.Epoch),
				TraceID: contextTraceID(job.TraceContext)}})
		}
	}
	for _, entry := range events {
		if err = addEvent(ctx, tx, entry.experiment, entry.event); err != nil {
			return jobs, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	for _, job := range jobs {
		if job.TraceContext != "" {
			telemetry.Observe(telemetry.JobContext(ctx, job.TraceContext), "lease_claimed", "scheduler", job.RunID, job.ID, job.Epoch)
		}
	}
	return jobs, nil
}

func contextTraceID(value string) string {
	parts := strings.Split(value, "-")
	if len(parts) == 4 && len(parts[1]) == 32 {
		return parts[1]
	}
	return ""
}

func (store Store) Complete(ctx context.Context, pool, jobID string, request Completion) error {
	if request.Epoch < 1 || len(request.Result) > 128 || len(request.Error) > 200 ||
		(request.Result == "") == (request.Error == "") {
		return ErrInvalid
	}
	tx, err := store.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var status, run, experiment, traceContext string
	var workerID, result *string
	var epoch int
	var lease *time.Time
	var benchmark bool
	err = tx.QueryRow(ctx, `
		SELECT j.status,j.worker_id,j.epoch,j.lease_until,j.result,r.id,r.experiment_id,r.benchmark,j.trace_context
		FROM jobs j JOIN runs r ON r.id=j.run_id JOIN experiments e ON e.id=r.experiment_id
		WHERE j.id=$1 AND e.pool=$2 FOR UPDATE OF j`, jobID, pool).
		Scan(&status, &workerID, &epoch, &lease, &result, &run, &experiment, &benchmark, &traceContext)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrStale
	}
	if err != nil {
		return err
	}
	owned := workerID != nil && *workerID == request.WorkerID && epoch == request.Epoch
	if owned && status == "completed" && result != nil && *result == request.Result {
		return nil
	}
	var now time.Time
	if err = tx.QueryRow(ctx, "SELECT clock_timestamp()").Scan(&now); err != nil {
		return err
	}
	if !owned || status != "running" || lease == nil || !lease.After(now) {
		event := Event{RunID: run, Actor: "SCHEDULER", Kind: "STALE_RESULT", Resource: jobID, Message: "Rejected an expired or superseded result", TraceID: contextTraceID(traceContext)}
		if err = addEvent(ctx, tx, experiment, event); err != nil {
			return err
		}
		if err = tx.Commit(ctx); err != nil {
			return err
		}
		return ErrStale
	}
	next, outcome, eventKind, message := "completed", "completed", "JOB_COMPLETED", "Committed job "+jobID[:8]
	if request.Error != "" {
		next, outcome, eventKind, message = "failed", "failed", "JOB_FAILED", "Job "+jobID[:8]+" execution failed"
		if epoch < 3 {
			next, eventKind, message = "queued", "JOB_REQUEUED", "Queued job "+jobID[:8]+" for another attempt"
		}
	}
	_, err = tx.Exec(ctx, `
		UPDATE jobs SET status=$2,result=nullif($3,''),lease_until=NULL,attempt_deadline=NULL,
		  finished_at=CASE WHEN $2='queued' THEN NULL ELSE clock_timestamp() END WHERE id=$1`, jobID, next, request.Result)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, "UPDATE job_attempts SET status=$3,finished_at=clock_timestamp() WHERE job_id=$1 AND epoch=$2", jobID, epoch, outcome)
	if err != nil {
		return err
	}
	if !benchmark || next != "completed" {
		if err = addEvent(ctx, tx, experiment, Event{RunID: run, Actor: "WORKER", Kind: eventKind,
			Resource: jobID, Message: message, TraceID: contextTraceID(traceContext)}); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (store Store) Reap(ctx context.Context) error {
	rows, err := store.DB.Query(ctx, `
		SELECT id FROM jobs WHERE status='running' AND lease_until<=clock_timestamp() ORDER BY lease_until LIMIT 100`)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, id := range ids {
		if err := store.expire(ctx, id); err != nil {
			return err
		}
	}
	_, err = store.DB.Exec(ctx, `
		UPDATE workers SET state='DEAD' WHERE state<>'DEAD' AND heartbeat_at<=clock_timestamp()-interval '5 seconds'`)
	return err
}

func (store Store) expire(ctx context.Context, id string) error {
	tx, err := store.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var epoch int
	var benchmark bool
	var experiment, run, traceContext string
	err = tx.QueryRow(ctx, `
		SELECT j.epoch,r.experiment_id,r.id,j.trace_context,r.benchmark FROM jobs j JOIN runs r ON r.id=j.run_id
		WHERE j.id=$1 AND j.status='running' AND j.lease_until<=clock_timestamp() FOR UPDATE OF j SKIP LOCKED`, id).
		Scan(&epoch, &experiment, &run, &traceContext, &benchmark)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if !benchmark {
		parent := telemetry.JobContext(ctx, traceContext)
		traceCtx, span := otel.Tracer("atlas-scheduler").Start(parent, "scheduler.lease_expired")
		defer span.End()
		span.SetAttributes(attribute.String("atlas.job_id", id), attribute.Int("atlas.attempt", epoch))
		if value := telemetry.ContextString(traceCtx); value != "" {
			traceContext = value
			ctx = traceCtx
		}
	}
	next, kind, message := "queued", "JOB_REQUEUED", "Requeued job "+id[:8]
	if epoch >= 3 {
		next, kind, message = "failed", "JOB_FAILED", "Job "+id[:8]+" exhausted its attempts"
	}
	_, err = tx.Exec(ctx, `
		UPDATE jobs SET status=$2,lease_until=NULL,attempt_deadline=NULL,trace_context=$3,
			finished_at=CASE WHEN $2='failed' THEN clock_timestamp() ELSE NULL END WHERE id=$1`, id, next, traceContext)
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "UPDATE job_attempts SET status='expired',finished_at=clock_timestamp() WHERE job_id=$1 AND epoch=$2", id, epoch); err != nil {
		return err
	}
	event := Event{RunID: run, Actor: "SCHEDULER", Kind: "LEASE_EXPIRED", Resource: id,
		Message: fmt.Sprintf("Lease expired for job %s · attempt %d", id[:8], epoch), TraceID: contextTraceID(traceContext)}
	if err = addEvent(ctx, tx, experiment, event); err != nil {
		return err
	}
	event.Kind, event.Message = kind, message
	if err = addEvent(ctx, tx, experiment, event); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	if !benchmark {
		telemetry.Observe(ctx, "lease_expired", "scheduler", run, id, epoch)
	}
	return nil
}
