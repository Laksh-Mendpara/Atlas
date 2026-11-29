package atlas

import (
	"context"
	"errors"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func testStore(t *testing.T) (context.Context, Store) {
	t.Helper()
	dsn := os.Getenv("ATLAS_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set ATLAS_TEST_DATABASE_URL to run PostgreSQL integration tests")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	t.Cleanup(cancel)
	admin, err := pgxpool.New(ctx, dsn)
	require(t, err)
	t.Cleanup(admin.Close)
	schema := "test_" + NewID()
	_, err = admin.Exec(ctx, "CREATE SCHEMA "+pgx.Identifier{schema}.Sanitize())
	require(t, err)
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = admin.Exec(ctx, "DROP SCHEMA "+pgx.Identifier{schema}.Sanitize()+" CASCADE")
	})
	config, err := pgxpool.ParseConfig(dsn)
	require(t, err)
	config.ConnConfig.RuntimeParams["search_path"] = schema
	db, err := pgxpool.NewWithConfig(ctx, config)
	require(t, err)
	t.Cleanup(db.Close)
	store := Store{DB: db}
	require(t, store.Migrate(ctx, os.DirFS("../../migrations")))
	require(t, store.Migrate(ctx, os.DirFS("../../migrations")))
	return ctx, store
}

func require(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func testWorker(t *testing.T, ctx context.Context, store Store, pool string) Worker {
	t.Helper()
	worker := Worker{ID: NewID(), Pool: pool, Capacity: Capacity, PodName: "worker-" + NewID()[:8], PodUID: NewID()}
	require(t, store.Register(ctx, worker, pool))
	_, err := store.Beat(ctx, pool, Heartbeat{WorkerID: worker.ID})
	require(t, err)
	return worker
}

func TestAutomaticCrashWaitsForLiveLease(t *testing.T) {
	ctx, store := testStore(t)
	actor, _, err := store.Guest(ctx)
	require(t, err)
	run, err := store.Submit(ctx, actor, "shared", "submission", "", "",
		Submission{Kind: "hash", Intensity: "low", Count: 2}, false)
	require(t, err)
	if _, err = store.Fault(ctx, actor, "shared", "wrong-run", NewID(), "", "crash"); !errors.Is(err, ErrConflict) {
		t.Fatalf("fault for a stale run returned %v", err)
	}
	id, err := store.Fault(ctx, actor, "shared", "automatic", run, "", "crash")
	require(t, err)
	first, second := testWorker(t, ctx, store, "shared"), testWorker(t, ctx, store, "shared")
	idle, err := store.Beat(ctx, "shared", Heartbeat{WorkerID: first.ID})
	require(t, err)
	if idle.Command != nil {
		t.Fatalf("idle worker received %+v", idle.Command)
	}
	claims := make([]Lease, 0, 2)
	for _, worker := range []Worker{first, second} {
		jobs, err := store.Claim(ctx, "shared", worker.ID, 1)
		require(t, err)
		if len(jobs) != 1 {
			t.Fatalf("worker got %d jobs, expected one", len(jobs))
		}
		claims = append(claims, jobs[0].Lease)
	}
	beat, err := store.Beat(ctx, "shared", Heartbeat{WorkerID: second.ID, Leases: []Lease{claims[1]}})
	require(t, err)
	if beat.Command == nil || beat.Command.ID != id {
		t.Fatalf("working pod received %+v", beat.Command)
	}
	beat, err = store.Beat(ctx, "shared", Heartbeat{WorkerID: first.ID, Leases: []Lease{claims[0]}})
	require(t, err)
	if beat.Command != nil {
		t.Fatalf("crash was sent to a second worker: %+v", beat.Command)
	}
	require(t, store.Complete(ctx, "shared", claims[0].ID, Completion{WorkerID: first.ID, Epoch: claims[0].Epoch, Result: "accepted"}))
	results, err := store.jobResults(ctx, "shared", run, actor)
	require(t, err)
	for _, job := range results {
		if job.ID == claims[0].ID && job.Kind == "hash" && job.Status == "completed" &&
			job.Attempts == 1 && job.Mine && job.Result != nil && *job.Result == "accepted" {
			return
		}
	}
	t.Fatalf("accepted result missing from exported job records: %+v", results)
}

func TestConcurrentClaimsAndFencedRecovery(t *testing.T) {
	ctx, store := testStore(t)
	actor, _, err := store.Guest(ctx)
	require(t, err)
	submission := Submission{Kind: "hash", Intensity: "low", Count: 12}
	run, err := store.Submit(ctx, actor, "shared", "first-submit", "", "", submission, false)
	require(t, err)
	again, err := store.Submit(ctx, actor, "shared", "first-submit", "", "", submission, false)
	require(t, err)
	if again != run {
		t.Fatalf("idempotency returned %s, expected %s", again, run)
	}
	workers := []Worker{testWorker(t, ctx, store, "shared"), testWorker(t, ctx, store, "shared"), testWorker(t, ctx, store, "shared")}
	type batch struct {
		worker Worker
		jobs   []Job
		err    error
	}
	var group sync.WaitGroup
	claims := make(chan batch, len(workers))
	for _, worker := range workers {
		group.Go(func() {
			jobs, err := store.Claim(ctx, "shared", worker.ID, Capacity)
			claims <- batch{worker: worker, jobs: jobs, err: err}
		})
	}
	group.Wait()
	close(claims)
	assigned := make(map[string]Worker)
	for result := range claims {
		require(t, result.err)
		for _, job := range result.jobs {
			if _, exists := assigned[job.ID]; exists || job.Epoch != 1 || job.RunID != run {
				t.Fatalf("unexpected first assignment %+v", job)
			}
			assigned[job.ID] = result.worker
		}
	}
	if len(assigned) != 12 {
		t.Fatalf("claimed %d jobs, expected 12", len(assigned))
	}
	var expiredID string
	var original Worker
	for id, worker := range assigned {
		expiredID, original = id, worker
		break
	}
	_, err = store.Fault(ctx, actor, "shared", "crash-first", run, original.ID, "crash")
	require(t, err)
	beat, err := store.Beat(ctx, "shared", Heartbeat{WorkerID: original.ID, Leases: []Lease{{ID: expiredID, Epoch: 1}}})
	require(t, err)
	if beat.Command == nil || beat.Command.Kind != "crash" || len(beat.Leases) != 1 {
		t.Fatalf("unexpected heartbeat %+v", beat)
	}
	_, err = store.DB.Exec(ctx, "UPDATE jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1", expiredID)
	require(t, err)
	require(t, store.Reap(ctx))
	replacement := testWorker(t, ctx, store, "shared")
	reclaimed, err := store.Claim(ctx, "shared", replacement.ID, Capacity)
	require(t, err)
	if len(reclaimed) != 1 || reclaimed[0].ID != expiredID || reclaimed[0].Epoch != 2 {
		t.Fatalf("unexpected recovery %+v", reclaimed)
	}
	stale := Completion{WorkerID: original.ID, Epoch: 1, Result: "obsolete"}
	if err := store.Complete(ctx, "shared", expiredID, stale); !errors.Is(err, ErrStale) {
		t.Fatalf("old result error = %v", err)
	}
	accepted := Completion{WorkerID: replacement.ID, Epoch: 2, Result: "accepted"}
	require(t, store.Complete(ctx, "shared", expiredID, accepted))
	require(t, store.Complete(ctx, "shared", expiredID, accepted))
	for id, worker := range assigned {
		if id != expiredID {
			require(t, store.Complete(ctx, "shared", id, Completion{WorkerID: worker.ID, Epoch: 1, Result: "done"}))
		}
	}
	state, err := store.Snapshot(ctx, "shared", Actor{})
	require(t, err)
	if state.Completed != 12 || state.Unaccounted != 0 || state.DuplicateCommits != 0 || state.RecoveryMS == nil {
		t.Fatalf("unexpected final state %+v", state)
	}
	events, reset, err := store.Events(ctx, "shared", Actor{}, 0, false)
	require(t, err)
	if reset {
		t.Fatal("a new cursor should be replayable")
	}
	wanted := map[string]bool{"LEASE_EXPIRED": false, "JOB_REQUEUED": false, "JOB_RECLAIMED": false, "STALE_RESULT": false}
	for index, entry := range events {
		if entry.Cursor != int64(index+1) {
			t.Fatalf("event cursor gap at %+v", entry)
		}
		if _, exists := wanted[entry.Kind]; exists {
			wanted[entry.Kind] = true
		}
	}
	for kind, seen := range wanted {
		if !seen {
			t.Errorf("missing %s event", kind)
		}
	}
}

func TestPersonalPoolsAndDrain(t *testing.T) {
	ctx, store := testStore(t)
	alice, _, err := store.Guest(ctx)
	require(t, err)
	bob, _, err := store.Guest(ctx)
	require(t, err)
	first, err := store.CreateExperiment(ctx, alice)
	require(t, err)
	second, err := store.CreateExperiment(ctx, bob)
	require(t, err)
	submission := Submission{Kind: "graph", Intensity: "high", Count: 1}
	_, err = store.Submit(ctx, alice, first, NewID(), "", "", submission, false)
	require(t, err)
	if _, err = store.Snapshot(ctx, first, bob); !errors.Is(err, ErrMissing) {
		t.Fatalf("unauthorized snapshot error = %v", err)
	}
	if _, err = store.Submit(ctx, bob, second, NewID(), "", "", submission, false); !errors.Is(err, ErrPoolBusy) {
		t.Fatalf("concurrent personal submission error = %v", err)
	}
	shared := testWorker(t, ctx, store, "shared")
	jobs, err := store.Claim(ctx, "shared", shared.ID, 1)
	require(t, err)
	if len(jobs) != 0 {
		t.Fatal("shared workers received a personal job")
	}
	personal := testWorker(t, ctx, store, "personal")
	jobs, err = store.Claim(ctx, "personal", personal.ID, 1)
	require(t, err)
	if len(jobs) != 1 {
		t.Fatalf("claimed %d jobs", len(jobs))
	}
	beat, err := store.Beat(ctx, "personal", Heartbeat{WorkerID: personal.ID, Draining: true, Leases: []Lease{jobs[0].Lease}})
	require(t, err)
	if len(beat.Leases) != 1 {
		t.Fatal("draining worker lost its lease")
	}
	if _, err = store.Claim(ctx, "personal", personal.ID, 1); !errors.Is(err, ErrStale) {
		t.Fatalf("draining worker claim error = %v", err)
	}
	require(t, store.Complete(ctx, "personal", jobs[0].ID, Completion{WorkerID: personal.ID, Epoch: jobs[0].Epoch, Result: "drained"}))
	_, err = store.Submit(ctx, bob, second, NewID(), "", "", submission, false)
	require(t, err)
}

func TestBenchmarkAccounting(t *testing.T) {
	ctx, store := testStore(t)
	actor, _, err := store.Guest(ctx)
	require(t, err)
	run, err := store.Submit(ctx, actor, "shared", NewID(), "", "", Submission{Kind: "sorting", Intensity: "medium", Count: 3}, true)
	require(t, err)
	worker := testWorker(t, ctx, store, "shared")
	jobs, err := store.Claim(ctx, "shared", worker.ID, Capacity)
	require(t, err)
	for _, job := range jobs {
		require(t, store.Complete(ctx, "shared", job.ID, Completion{WorkerID: worker.ID, Epoch: job.Epoch, Result: "valid"}))
	}
	report, err := store.Measure(ctx, run, "1234567", "test fixture", 1)
	require(t, err)
	if !report.Valid() || report.Completed != 3 || report.Lost != 0 || report.RecoveryMS != nil {
		t.Fatalf("unexpected benchmark report %+v", report)
	}
	require(t, store.RecordBenchmark(ctx, report))
	require(t, store.RecordBenchmark(ctx, report))
	reports, err := store.Benchmarks(ctx)
	require(t, err)
	if len(reports) != 1 {
		t.Fatalf("got %d imported reports, expected 1", len(reports))
	}
}
