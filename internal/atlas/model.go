package atlas

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"time"
)

const (
	Capacity          = 4
	PublicJobLimit    = 500
	BenchmarkJobLimit = 100_000
	MaxRunCrashes     = 5
)

var (
	ErrMissing  = errors.New("not found")
	ErrConflict = errors.New("request conflicts with current lab state")
	ErrPoolBusy = errors.New("the worker pool is currently running another experiment")
	ErrLimit    = errors.New("the run or account reached its action limit")
	ErrStale    = errors.New("the worker no longer owns this lease")
	ErrInvalid  = errors.New("invalid request")
)

func NewID() string {
	var value [16]byte
	if _, err := rand.Read(value[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(value[:])
}

type Actor struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Submission struct {
	Kind      string `json:"kind"`
	Intensity string `json:"intensity"`
	Count     int    `json:"count"`
	Preset    string `json:"preset,omitempty"`
	Paced     bool   `json:"paced,omitempty"`
}

func (submission *Submission) Validate(benchmark bool) bool {
	if submission.Preset == "incident" && !benchmark {
		*submission = Submission{Kind: "graph", Intensity: "medium", Count: PublicJobLimit, Preset: "incident"}
	}
	if submission.Preset != "" && (benchmark && submission.Preset != "benchmark-crash" || !benchmark && submission.Preset != "incident") {
		return false
	}
	maximum := PublicJobLimit
	if benchmark {
		maximum = BenchmarkJobLimit
	}
	if submission.Count < 1 || submission.Count > maximum {
		return false
	}
	switch submission.Kind {
	case "hash", "compression", "sorting", "graph":
	default:
		return false
	}
	switch submission.Intensity {
	case "low", "medium", "high":
		return true
	}
	return false
}

type Worker struct {
	ID          string    `json:"id"`
	Pool        string    `json:"pool"`
	PodName     string    `json:"podName"`
	PodUID      string    `json:"podUid,omitempty"`
	Capacity    int       `json:"capacity"`
	State       string    `json:"state"`
	Active      int       `json:"active"`
	HeartbeatAt time.Time `json:"heartbeatAt"`
}

type Lease struct {
	ID    string `json:"id"`
	Epoch int    `json:"epoch"`
}

type Job struct {
	Lease
	RunID        string    `json:"runId"`
	Kind         string    `json:"kind"`
	Intensity    string    `json:"intensity"`
	Seed         int64     `json:"seed"`
	Paced        bool      `json:"paced"`
	TraceContext string    `json:"traceContext,omitempty"`
	QueueSeconds float64   `json:"-"`
	LeaseUntil   time.Time `json:"leaseUntil"`
}

type Heartbeat struct {
	WorkerID string  `json:"workerId"`
	Draining bool    `json:"draining"`
	Leases   []Lease `json:"leases"`
}

type HeartbeatResult struct {
	Leases  []Lease  `json:"leases"`
	Command *Command `json:"command,omitempty"`
}

type Command struct {
	ID    string    `json:"id"`
	RunID string    `json:"runId"`
	Kind  string    `json:"kind"`
	Until time.Time `json:"until"`
}

type Completion struct {
	WorkerID string `json:"workerId"`
	Epoch    int    `json:"epoch"`
	Result   string `json:"result,omitempty"`
	Error    string `json:"error,omitempty"`
}

type Event struct {
	Cursor   int64     `json:"cursor"`
	RunID    string    `json:"runId,omitempty"`
	Actor    string    `json:"actor"`
	Kind     string    `json:"kind"`
	Resource string    `json:"resource"`
	Message  string    `json:"message"`
	TraceID  string    `json:"traceId,omitempty"`
	At       time.Time `json:"at"`
}

type Scale struct {
	Desired   int  `json:"desired"`
	Ready     int  `json:"ready"`
	Available bool `json:"available"`
}

type Snapshot struct {
	ID               string   `json:"id"`
	Pool             string   `json:"pool"`
	RunID            string   `json:"runId,omitempty"`
	Submitted        int      `json:"submitted"`
	Queued           int      `json:"queued"`
	Running          int      `json:"running"`
	Completed        int      `json:"completed"`
	Failed           int      `json:"failed"`
	Throughput       float64  `json:"throughput"`
	Workers          []Worker `json:"workers"`
	Cursor           int64    `json:"cursor"`
	Scale            Scale    `json:"scale"`
	RecoveryMS       *float64 `json:"recoveryMs"`
	CrashCount       int      `json:"crashCount"`
	CrashLimit       int      `json:"crashLimit"`
	CrashID          string   `json:"crashId,omitempty"`
	CrashPending     bool     `json:"crashPending"`
	CrashStatus      string   `json:"crashStatus,omitempty"`
	SlowUsed         bool     `json:"slowUsed"`
	PoolOccupied     bool     `json:"poolOccupied"`
	DuplicateCommits int      `json:"duplicateCommits"`
	Unaccounted      int      `json:"unaccounted"`
}
