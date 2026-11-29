# ATLAS — Final Project Definition

**ATLAS is a self-observing distributed execution platform integrated into your portfolio.**

The portfolio itself stays simple and professional. The distinctive part is the **live systems lab** where users can submit workloads, watch workers scale, inject failures, and inspect exactly how the system recovers.

The project should prove:

- backend engineering
- distributed systems
- Kubernetes
- autoscaling
- fault tolerance
- observability
- correctness under failure

without becoming a giant feature dump.

---

## Core idea

A visitor can do this:

```text
1. Submit 500 jobs
2. Watch the queue grow
3. Kubernetes scales workers from 2 → 8
4. User crashes one worker
5. Scheduler detects lease expiry
6. Unfinished jobs are requeued
7. Kubernetes replaces the crashed worker
8. All jobs finish
9. User inspects the timeline and metrics
```

That is the entire story of ATLAS.

---

# Final feature set

I would keep exactly these **7 features**.

## 1. Distributed job execution

Users submit predefined workloads.

Supported jobs:

```text
Hash
Compression
Sorting
Graph Search
```

Example:

```text
Workload: Compression
Jobs: 500
Intensity: Medium

[Run]
```

The scheduler distributes those jobs among available workers.

Architecture:

```text
                  ATLAS Server
                      |
                  Scheduler
                      |
        +-------------+-------------+
        |             |             |
        v             v             v
      Worker 1      Worker 2      Worker 3
```

No arbitrary user code.

That avoids turning this into a remote-code-execution security project.

---

# 2. Worker lifecycle management

Workers run as Kubernetes pods.

Each worker starts by registering with ATLAS.

```text
Pod starts
   ↓
Worker process starts
   ↓
Register with scheduler
   ↓
Start heartbeat
   ↓
READY
   ↓
Receive jobs
```

Each worker reports:

```text
worker ID
active jobs
capacity
last heartbeat
status
```

Worker states:

```text
STARTING
READY
BUSY
DRAINING
DEAD
```

This should be visible in the frontend.

---

# 3. Autoscaling

Workers live in a Kubernetes Deployment.

Example:

```yaml
replicas: 2
```

But the number of replicas changes automatically.

ATLAS exposes a queue metric:

```text
atlas_jobs_queued
```

Example:

```text
atlas_jobs_queued = 420
```

KEDA/HPA reads this metric.

Suppose your policy is:

```text
target queue = 50 jobs per worker
min workers = 2
max workers = 10
```

Then:

\[
desiredWorkers =
\left\lceil
\frac{queuedJobs}{50}
\right\rceil
\]

For 420 jobs:

\[
\lceil 420/50 \rceil = 9
\]

Kubernetes scales:

```text
2 → 9 workers
```

As the queue drains:

```text
420
 ↓
260
 ↓
95
 ↓
0
```

after a cooldown, workers scale back:

```text
9 → 2
```

This gives you a real cloud-scaling demo.

---

# 4. Fault injection

Keep only two chaos actions.

### Crash worker

User presses:

```text
[Crash Worker]
```

ATLAS tells that worker process to terminate.

For example:

```go
os.Exit(1)
```

Then:

```text
worker disappears
      ↓
heartbeats stop
      ↓
lease expires
      ↓
jobs requeued
      ↓
other workers take them
```

At the same time Kubernetes detects the failed container and restores the desired replica count.

---

### Slow worker

User can simulate:

```text
worker-4 latency = +1500 ms
```

The worker still sends heartbeats, but jobs complete slowly.

This demonstrates:

```text
healthy infrastructure
≠
healthy application performance
```

That's a useful systems lesson.

---

# 5. Leases and fencing

This is the most important correctness mechanism.

When scheduler gives a job to a worker:

```text
job-81
worker-2
epoch = 7
lease expires in 5s
```

If worker-2 disappears, scheduler reassigns the job:

```text
job-81
worker-5
epoch = 8
```

Now imagine old worker-2 comes back and submits:

```text
epoch = 7
```

Backend compares:

```text
current job epoch = 8
received epoch = 7
```

and rejects it:

```text
STALE RESULT
```

So your guarantee becomes:

> **At-least-once execution with fenced result commits.**

That is a much stronger and more realistic claim than saying "exactly once."

---

# 6. Shared activity log with usernames

Users should have visible identities.

Logged-in users:

```text
GitHub OAuth
```

Guests:

```text
guest-A72C
guest-91FD
```

Every action creates an event.

Example:

```text
15:42:01 @alice     submitted 500 jobs
15:42:02 SYSTEM     queue reached 481
15:42:03 AUTOSCALER requested 2 → 8 workers
15:42:06 KUBERNETES worker-6 READY
15:42:08 @bob       crashed worker-3
15:42:10 SYSTEM     lease expired
15:42:10 SYSTEM     requeued 14 jobs
15:42:12 KUBERNETES restored capacity
```

This gives the lab a collaborative feel.

Your event model could be:

```go
type Event struct {
    ID           string
    ExperimentID string

    ActorID      string
    ActorName    string
    ActorType    string

    Action       string
    ResourceID   string

    Timestamp    time.Time
    Metadata     map[string]any
}
```

Actor types:

```text
USER
SYSTEM
AUTOSCALER
KUBERNETES
WORKER
```

---

# 7. Live observability dashboard

This is the primary frontend experience.

Show:

```text
Workers
Queue
Throughput
Jobs running
Jobs completed
Scaling state
```

Example:

```text
WORKERS

worker-1   ● READY      2/4 jobs
worker-2   ● BUSY       4/4 jobs
worker-3   × DEAD
worker-4   ◌ STARTING
```

And:

```text
Queue
███████████████ 312

Running
██████ 56

Completed
████████████████████████ 132
```

Then a timeline:

```text
15:42:07 JOB_ASSIGNED       worker-3
15:42:08 WORKER_CRASHED     worker-3
15:42:10 LEASE_EXPIRED      job-781
15:42:10 JOB_REQUEUED       job-781
15:42:11 JOB_ASSIGNED       worker-6
15:42:12 JOB_COMPLETED      job-781
```

This should all be backed by actual events.

---

# Final architecture

Keep it relatively small.

```text
                       Browser
                          |
                          v
                   Next.js Frontend
                          |
                          v
                    ATLAS Server
                    Go backend
                          |
              +-----------+-----------+
              |                       |
              v                       v
          PostgreSQL              Scheduler
              |                       ^
              |                       |
       Queue metrics                  |
              |                       |
              v                       |
             KEDA                     |
              |                       |
              v                       |
       Kubernetes Deployment         |
              |                       |
        replicas = 2–10              |
              |                       |
       +------+------+------+         |
       |      |      |      |         |
       v      v      v      v         |
      W1     W2     W3     W4 --------+
```

And for live UI updates:

```text
ATLAS Server
    |
 WebSocket
    |
 Frontend
```

---

# Backend components

You don't need many microservices.

Use just:

```text
atlas-server
atlas-worker
atlas-benchmark
```

## atlas-server

Contains:

```text
API
scheduler
worker registry
lease manager
event system
chaos controller
metrics endpoint
```

## atlas-worker

Contains:

```text
registration
heartbeat
job executor
chaos hooks
result reporting
```

## atlas-benchmark

Used to run repeatable performance tests.

---

# Worker communication

For version 1, use HTTP polling.

Worker does:

```text
POST /workers/register

POST /workers/heartbeat

POST /jobs/claim

POST /jobs/:id/complete
```

This is simple and reliable.

Later you can replace job polling with a bidirectional gRPC stream.

But don't start there.

---

# Kubernetes management

Docker packages workers.

Kubernetes manages copies of them.

```text
Docker image:
atlas-worker:v1
```

Kubernetes Deployment:

```text
atlas-worker
replicas: dynamic
```

KEDA modifies replica count.

Your own scheduler does **not** create containers directly.

That's an important separation.

---

# Chaos control implementation

Do not run shell commands like:

```bash
kubectl delete pod ...
```

from your backend.

Instead:

```text
Frontend
   ↓
ATLAS API
   ↓
Chaos Controller
   ↓
Kubernetes API
```

Use the Kubernetes Go client.

For process crashes, you can also call a private internal endpoint on the worker.

Example:

```text
POST /internal/chaos/crash
```

Worker executes:

```go
os.Exit(1)
```

For pod eviction, use the Kubernetes API.

The API service account should have only narrowly scoped permissions.

---

# User experiment isolation

Don't let random users destroy the shared production environment.

I would use two modes.

## Personal experiment

Each user controls their own workload.

They can:

```text
submit jobs
change workload size
crash one worker
slow one worker
```

## Shared Chaos Room

One shared public experiment where everyone can watch actions.

Example:

```text
@alice added 200 jobs
@bob crashed worker-4
@charlie slowed worker-7
```

Actions should be rate-limited.

---

# Database

Use PostgreSQL.

Keep these tables:

```text
users
experiments
jobs
job_attempts
workers
events
benchmark_runs
```

## jobs

```text
id
experiment_id
type
status
current_epoch
created_at
completed_at
```

## job_attempts

```text
id
job_id
worker_id
epoch
status
started_at
completed_at
```

## workers

```text
id
pod_name
status
last_heartbeat
capacity
active_jobs
```

## events

```text
id
experiment_id
actor_id
actor_type
action
resource_id
timestamp
metadata
```

---

# APIs

Something like:

```text
POST /api/experiments
GET  /api/experiments/:id

POST /api/experiments/:id/jobs

GET  /api/experiments/:id/workers

POST /api/experiments/:id/chaos/crash
POST /api/experiments/:id/chaos/slow

GET  /api/experiments/:id/events
```

WebSocket:

```text
/ws/experiments/:id
```

Streams:

```text
job submitted
worker created
worker crashed
lease expired
job requeued
worker scaled
job completed
```

---

# Autoscaling metric

Version 1:

```text
atlas_jobs_queued
```

That's enough.

Later you can add:

```text
atlas_oldest_job_age_seconds
atlas_jobs_completed_total
atlas_job_duration_seconds
atlas_workers_ready
```

But don't overcomplicate the first version.

---

# Kubernetes configuration

Something like:

```text
namespace: atlas

Deployment:
atlas-server

Deployment:
atlas-worker

Service:
atlas-server

KEDA ScaledObject:
atlas-worker-scaler
```

Minimum:

```text
2 workers
```

Maximum:

```text
10 workers
```

This keeps cloud cost bounded.

---

# Graceful scale-down

When Kubernetes scales:

```text
8 → 2
```

a worker should not disappear unnecessarily mid-job.

On `SIGTERM`:

```text
READY
 ↓
DRAINING
```

Worker tells scheduler:

```text
no more jobs
```

Finishes current jobs if possible.

Then exits.

If it dies early, leases recover the unfinished jobs.

---

# Benchmark page

Have only a few meaningful metrics.

Example:

```text
ATLAS Benchmark

Jobs                    100,000
Workers                 8

Throughput              7,821 jobs/s
p50 scheduling latency  1.7 ms
p95 scheduling latency  4.3 ms
p99 scheduling latency  7.8 ms

Worker crash recovery   1.84 s
Lost jobs               0
Duplicate commits       0
```

These must be actual measured values.

Also show:

```text
Commit
Machine
Worker count
Job type
Test duration
```

That gives credibility.

---

# Main demo

This should be the page recruiters or engineers land on.

## ATLAS Incident Demo

Starting state:

```text
Workers      2
Queue        0
Autoscaling  ON
```

User clicks:

```text
[Generate 500 jobs]
```

Then:

```text
queue = 487
```

System says:

```text
Scaling 2 → 8 workers
```

New workers appear.

Then user clicks:

```text
[Crash worker-4]
```

Event log:

```text
15:52:04 @laksh      crashed worker-4
15:52:04 SYSTEM      worker-4 disconnected
15:52:06 SYSTEM      lease expired
15:52:06 SYSTEM      requeued 17 jobs
15:52:07 KUBERNETES  replacement worker starting
15:52:08 worker-9    READY
```

Eventually:

```text
INCIDENT COMPLETE

Jobs submitted       500
Jobs completed       500
Lost                  0
Duplicate commits     0

Workers
2 → 8 → 2

Failures
1

Recovery
1.96 s
```

That is your flagship interaction.

---

# Portfolio structure

Keep the normal website simple.

```text
/
├── About
├── Experience
├── Projects
├── ATLAS
└── Resume
```

ATLAS routes:

```text
/atlas
/atlas/experiment
/atlas/benchmarks
```

No need for 20 pages.

---

# Repository structure

```text
atlas/
│
├── web/
│
├── server/
│   ├── api/
│   ├── scheduler/
│   ├── workers/
│   ├── leases/
│   ├── chaos/
│   ├── events/
│   └── metrics/
│
├── worker/
│   ├── executor/
│   ├── heartbeat/
│   └── chaos/
│
├── benchmark/
│
├── migrations/
│
├── deploy/
│   ├── Dockerfile.server
│   ├── Dockerfile.worker
│   └── kubernetes/
│
└── docs/
    ├── architecture.md
    ├── failure-model.md
    └── benchmarks.md
```

---

# Build order

I would implement it in this exact order:

1. Build normal portfolio.
2. Build Go server.
3. Build one worker.
4. Add job queue.
5. Run multiple workers locally.
6. Add scheduler.
7. Add worker heartbeat.
8. Add leases.
9. Add epochs/fencing.
10. Add event stream.
11. Build live frontend visualization.
12. Dockerize server/workers.
13. Deploy workers to Kubernetes.
14. Add KEDA autoscaling.
15. Add crash/slow-worker chaos.
16. Add usernames and audit events.
17. Add benchmark runner.
18. Harden security and quotas.

Do not start with Kubernetes.

Get the distributed execution logic correct locally first.

---

# What not to add

I would explicitly avoid:

```text
Kafka
Redis unless necessary
Raft
custom consensus
browser OS
WebAssembly runtime
custom programming language
arbitrary user code execution
AI chatbot
TLA+
Kubernetes operators
service mesh
multi-cloud deployment
```

All of those can distract from the core system.

---

# The final pitch

If a recruiter asks:

> What did you build?

You can say:

> **I built ATLAS, a Kubernetes-backed distributed execution platform integrated into my portfolio. Users can submit workloads, the platform automatically scales worker pods based on queue pressure, and users can inject controlled worker failures. ATLAS uses heartbeats, leases, retries, and fencing epochs to recover jobs safely, while a live event stream shows exactly how the incident unfolds.**

If a senior engineer digs deeper, you have real things to discuss:

```text
Why queue-based scaling?
Why not CPU-based scaling?
How are stale results prevented?
What happens when a worker dies mid-job?
How is scale-down handled?
How does Kubernetes differ from your scheduler?
Why at-least-once?
How are workers discovered?
How is chaos access secured?
```

That's exactly what you want.

**ATLAS should feel like a small production system that happens to be your portfolio, not a portfolio pretending to be a production system.**
