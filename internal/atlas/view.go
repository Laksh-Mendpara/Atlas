package atlas

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"atlas/internal/telemetry"
	"github.com/jackc/pgx/v5"
)

func (store Store) Fault(ctx context.Context, actor Actor, experiment, key, requestedRun, worker, kind string) (string, error) {
	if (kind != "crash" && kind != "slow") || (worker != "" && !validObservationID(worker)) ||
		(requestedRun != "" && !validObservationID(requestedRun)) {
		return "", ErrInvalid
	}
	tx, err := store.DB.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	pool, err := experimentPool(ctx, tx, experiment, actor)
	if err != nil {
		return "", err
	}
	var run *string
	if err = tx.QueryRow(ctx, "SELECT run_id FROM pools WHERE name=$1 FOR UPDATE", pool).Scan(&run); err != nil {
		return "", err
	}
	fingerprint := digest(kind + worker + requestedRun)
	previous, err := idempotent(ctx, tx, actor.ID, experiment, key, fingerprint)
	if err != nil || previous != "" {
		return previous, err
	}
	if run == nil || (requestedRun != "" && *run != requestedRun) {
		return "", ErrConflict
	}
	if kind == "crash" {
		var count int
		var pending bool
		err = tx.QueryRow(ctx, `SELECT count(*), coalesce(bool_or(first_reclaimed_at IS NULL AND expires_at>clock_timestamp()),false)
			FROM fault_commands WHERE run_id=$1 AND kind='crash'`, *run).Scan(&count, &pending)
		if err != nil {
			return "", err
		}
		if count >= MaxRunCrashes {
			return "", ErrLimit
		}
		if pending {
			return "", ErrConflict
		}
	}
	var target *string
	destination := "the next worker with a live job lease"
	if worker == "" {
		var active bool
		err = tx.QueryRow(ctx, `
			SELECT EXISTS(SELECT 1 FROM runs r JOIN jobs j ON j.run_id=r.id
				WHERE r.id=$1 AND r.experiment_id=$2 AND j.status IN ('queued','running'))`, *run, experiment).Scan(&active)
		if err != nil {
			return "", err
		}
		if !active {
			return "", ErrConflict
		}
	} else {
		var pod string
		err = tx.QueryRow(ctx, `
		SELECT w.pod_name FROM workers w JOIN runs r ON r.id=$2 AND r.experiment_id=$3
		WHERE w.id=$1 AND w.pool=$4 AND w.state='READY' AND w.heartbeat_at>clock_timestamp()-interval '5 seconds'
		    AND EXISTS (SELECT 1 FROM jobs j WHERE j.run_id=r.id AND j.worker_id=w.id AND j.status='running' AND j.lease_until>clock_timestamp())
		FOR UPDATE OF w`, worker, *run, experiment, pool).Scan(&pod)
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrConflict
		}
		if err != nil {
			return "", err
		}
		destination, target = pod, &worker
	}
	id := NewID()
	seconds := 10
	if kind == "slow" {
		seconds = 20
	}
	tag, err := tx.Exec(ctx, `
		INSERT INTO fault_commands(id,run_id,worker_id,kind,expires_at)
		VALUES($1,$2,$3,$4,clock_timestamp()+make_interval(secs=>$5::double precision)) ON CONFLICT DO NOTHING`,
		id, *run, target, kind, seconds)
	if err != nil {
		return "", err
	}
	if tag.RowsAffected() == 0 {
		return "", ErrLimit
	}
	if err = remember(ctx, tx, actor.ID, experiment, key, fingerprint, id); err != nil {
		return "", err
	}
	event := Event{RunID: *run, Actor: actor.Name, Kind: "WORKER_SLOW_REQUESTED", Resource: id, Message: "Requested a 1.5s slowdown on " + destination}
	if kind == "crash" {
		event.Kind, event.Message = "WORKER_CRASH_REQUESTED", "Requested a process crash on "+destination
	}
	if err = addEvent(ctx, tx, experiment, event); err != nil {
		return "", err
	}
	if err = tx.Commit(ctx); err != nil {
		return "", err
	}
	if kind == "crash" {
		telemetry.Observe(ctx, "worker_crash_requested", "scheduler", *run, "", 0)
	}
	return id, nil
}

func (store Store) Snapshot(ctx context.Context, experiment string, actor Actor) (Snapshot, error) {
	snapshot := Snapshot{ID: experiment, Workers: []Worker{}, CrashLimit: MaxRunCrashes}
	tx, err := store.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return snapshot, err
	}
	defer tx.Rollback(ctx)
	snapshot.Pool, err = experimentPool(ctx, tx, experiment, actor)
	if err != nil {
		return snapshot, err
	}
	err = tx.QueryRow(ctx, `
		SELECT id,submitted FROM runs WHERE experiment_id=$1 ORDER BY created_at DESC LIMIT 1`,
		experiment).Scan(&snapshot.RunID, &snapshot.Submitted)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return snapshot, err
	}
	if snapshot.RunID != "" {
		err = tx.QueryRow(ctx, `
			SELECT count(*) FILTER (WHERE status='queued'),count(*) FILTER (WHERE status='running'),
			       count(*) FILTER (WHERE status='completed'),count(*) FILTER (WHERE status='failed'),
			       count(*) FILTER (WHERE status='completed' AND finished_at>clock_timestamp()-interval '10 seconds')/10.0,
                (SELECT count(*) FROM (
                    SELECT a.job_id FROM job_attempts a JOIN jobs completed ON completed.id=a.job_id
                    WHERE completed.run_id=$1 AND a.status='completed' GROUP BY a.job_id HAVING count(*)>1
                ) duplicate)
			FROM jobs WHERE run_id=$1`, snapshot.RunID).
			Scan(&snapshot.Queued, &snapshot.Running, &snapshot.Completed, &snapshot.Failed, &snapshot.Throughput, &snapshot.DuplicateCommits)
		if err != nil {
			return snapshot, err
		}
		err = tx.QueryRow(ctx, `
			WITH crashes AS (SELECT *,count(*) OVER () AS total FROM fault_commands WHERE run_id=$1 AND kind='crash')
			SELECT coalesce(c.total,0),coalesce(c.id,''),
			       coalesce(c.first_reclaimed_at IS NULL AND c.expires_at>clock_timestamp(),false),
			       EXISTS(SELECT 1 FROM fault_commands WHERE run_id=$1 AND kind='slow'),
			       extract(epoch FROM c.first_reclaimed_at-c.delivered_at)::float8*1000,
			       CASE WHEN c.id IS NULL THEN '' WHEN c.first_reclaimed_at IS NOT NULL THEN 'recovered'
			            WHEN c.delivered_at IS NOT NULL THEN 'sent' WHEN c.expires_at<=clock_timestamp() THEN 'expired'
			            ELSE 'waiting' END
			FROM (SELECT 1) s LEFT JOIN LATERAL (SELECT * FROM crashes ORDER BY created_at DESC,id DESC LIMIT 1) c ON true`, snapshot.RunID).
			Scan(&snapshot.CrashCount, &snapshot.CrashID, &snapshot.CrashPending, &snapshot.SlowUsed, &snapshot.RecoveryMS, &snapshot.CrashStatus)
		if err != nil {
			return snapshot, err
		}
	}
	snapshot.Unaccounted = snapshot.Submitted - snapshot.Queued - snapshot.Running - snapshot.Completed - snapshot.Failed
	err = tx.QueryRow(ctx, `
		SELECT EXISTS(SELECT 1 FROM pools p JOIN runs r ON r.id=p.run_id WHERE p.name=$1
		    AND r.experiment_id<>$2 AND (EXISTS(SELECT 1 FROM jobs WHERE run_id=r.id AND status IN ('queued','running'))
                OR EXISTS(SELECT 1 FROM fault_commands WHERE run_id=r.id AND expires_at>clock_timestamp()))),
		    coalesce((SELECT cursor FROM event_cursors WHERE experiment_id=$2),0)`, snapshot.Pool, experiment).
		Scan(&snapshot.PoolOccupied, &snapshot.Cursor)
	if err != nil {
		return snapshot, err
	}
	if !snapshot.PoolOccupied {
		rows, err := tx.Query(ctx, `
			SELECT w.id,w.pool,w.pod_name,w.capacity,w.state,w.heartbeat_at,
				(SELECT count(*) FROM jobs j WHERE j.worker_id=w.id AND j.run_id=$2 AND j.status='running')
			FROM workers w
			WHERE w.pool=$1 AND (
				w.state<>'DEAD' OR EXISTS(SELECT 1 FROM job_attempts a JOIN jobs j ON j.id=a.job_id WHERE j.run_id=$2 AND a.worker_id=w.id))
			ORDER BY (w.state='DEAD'),w.pod_name,w.heartbeat_at DESC LIMIT 30`, snapshot.Pool, snapshot.RunID)
		if err != nil {
			return snapshot, err
		}
		for rows.Next() {
			var worker Worker
			if err = rows.Scan(&worker.ID, &worker.Pool, &worker.PodName, &worker.Capacity, &worker.State, &worker.HeartbeatAt, &worker.Active); err != nil {
				rows.Close()
				return snapshot, err
			}
			if worker.State == "READY" && worker.Active >= worker.Capacity {
				worker.State = "BUSY"
			}
			snapshot.Workers = append(snapshot.Workers, worker)
		}
		if err = rows.Err(); err != nil {
			return snapshot, err
		}
	}
	return snapshot, tx.Commit(ctx)
}

func (store Store) Events(ctx context.Context, experiment string, actor Actor, after int64, recent bool) ([]Event, bool, error) {
	events := []Event{}
	if _, err := experimentPool(ctx, store.DB, experiment, actor); err != nil {
		return events, false, err
	}
	var earliest, current int64
	err := store.DB.QueryRow(ctx, `
		SELECT coalesce((SELECT min(cursor) FROM events WHERE experiment_id=$1),0),
		    coalesce((SELECT cursor FROM event_cursors WHERE experiment_id=$1),0)`, experiment).Scan(&earliest, &current)
	if err != nil {
		return events, false, err
	}
	if !recent && (after > current || (earliest > 0 && after < earliest-1) || (earliest == 0 && after < current)) {
		return events, true, nil
	}
	query := `SELECT cursor,coalesce(run_id,''),actor,kind,resource,message,trace_id,occurred_at
		FROM events WHERE experiment_id=$1 AND cursor>$2 ORDER BY cursor LIMIT 250`
	if recent {
		query = `SELECT * FROM (SELECT cursor,coalesce(run_id,''),actor,kind,resource,message,trace_id,occurred_at
			FROM events WHERE experiment_id=$1 AND cursor>$2 AND run_id=(
                    SELECT id FROM runs WHERE experiment_id=$1 ORDER BY created_at DESC LIMIT 1
                ) ORDER BY cursor DESC LIMIT 1500) last ORDER BY cursor`
	}
	rows, err := store.DB.Query(ctx, query, experiment, after)
	if err != nil {
		return events, false, err
	}
	for rows.Next() {
		var event Event
		if err = rows.Scan(&event.Cursor, &event.RunID, &event.Actor, &event.Kind, &event.Resource, &event.Message, &event.TraceID, &event.At); err != nil {
			rows.Close()
			return events, false, err
		}
		events = append(events, event)
	}
	return events, false, rows.Err()
}

func (store Store) PoolDepth(ctx context.Context, pool string) (int, error) {
	var count int
	err := store.DB.QueryRow(ctx, `SELECT count(*) FROM jobs j JOIN pools p ON p.run_id=j.run_id
		WHERE p.name=$1 AND j.status='queued'`, pool).Scan(&count)
	return count, err
}

func (store Store) PoolReady(ctx context.Context, pool string) (int, error) {
	var count int
	err := store.DB.QueryRow(ctx, `
		SELECT count(*) FROM workers WHERE pool=$1 AND state='READY' AND heartbeat_at>clock_timestamp()-interval '5 seconds'`, pool).Scan(&count)
	return count, err
}

func (store Store) Observe(ctx context.Context, pool string, event Event) error {
	tx, err := store.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var experiment string
	err = tx.QueryRow(ctx, `
		SELECT r.id,r.experiment_id FROM pools p JOIN runs r ON r.id=p.run_id
		WHERE p.name=$1 AND (EXISTS(SELECT 1 FROM jobs WHERE run_id=r.id AND status IN ('queued','running'))
		    OR r.created_at>clock_timestamp()-interval '10 minutes')`, pool).Scan(&event.RunID, &experiment)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if err = addEvent(ctx, tx, experiment, event); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (store Store) CanReadTrace(ctx context.Context, experiment, traceID string, actor Actor) error {
	if _, err := experimentPool(ctx, store.DB, experiment, actor); err != nil {
		return err
	}
	var exists bool
	err := store.DB.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM events WHERE experiment_id=$1 AND trace_id=$2)", experiment, traceID).Scan(&exists)
	if err == nil && !exists {
		return ErrMissing
	}
	return err
}

func (store Store) Benchmarks(ctx context.Context) ([]json.RawMessage, error) {
	rows, err := store.DB.Query(ctx, "SELECT report FROM benchmark_runs ORDER BY created_at DESC LIMIT 50")
	if err != nil {
		return nil, err
	}
	reports := []json.RawMessage{}
	for rows.Next() {
		var report json.RawMessage
		if err = rows.Scan(&report); err != nil {
			rows.Close()
			return nil, err
		}
		reports = append(reports, report)
	}
	return reports, rows.Err()
}

func (store Store) RecordBenchmark(ctx context.Context, report Benchmark) error {
	if !report.Valid() {
		return fmt.Errorf("benchmark report: %w", ErrInvalid)
	}
	value, err := json.Marshal(report)
	if err != nil {
		return err
	}
	_, err = store.DB.Exec(ctx, "INSERT INTO benchmark_runs(id,report) VALUES($1,$2) ON CONFLICT(id) DO NOTHING", report.ID, value)
	return err
}
