# Architecture and failure model

```mermaid
flowchart LR
  Browser --> Caddy
  Caddy --> Web[Next.js]
  Caddy --> API[Go API and scheduler]
  API --> DB[(PostgreSQL)]
  KEDA -->|Read queued jobs per pool| API
  KEDA --> HPA
  HPA --> Shared[Shared worker Deployment]
  HPA --> Personal[Personal worker Deployment]
  Shared -->|Register, heartbeat, claim, complete| API
  Personal -->|Register, heartbeat, claim, complete| API
  API --> Collector[OpenTelemetry Collector]
  Collector --> Tempo
  Collector --> Loki
  Prometheus -->|Scrape| API
  Prometheus -->|Scrape| Collector
  Grafana --> Prometheus
  Grafana --> Tempo
  Grafana --> Loki
```

## Queue and result guarantees

- Submission locks the pool row. Pool admission, job insertion, idempotency, and timeline updates commit together. Personal data access uses the owner’s session.
- Claims lock the worker to enforce its capacity, then select queued jobs using `FOR UPDATE SKIP LOCKED`. Each claim advances the epoch and creates an attempt with a five-second lease. Heartbeats renew held leases up to the 30-second attempt deadline.
- Completion locks the job and checks ownership, epoch, and lease against PostgreSQL’s current time. Duplicate delivery of the already accepted result returns success. The partial unique index also prevents two committed attempts for the same job.
- The reaper runs every 500 ms. An expired attempt is requeued until the third failure, when it becomes terminally failed. Workers can execute more than one attempt, and only one result can commit.
- If the server fails after committing a claim but before sending the response, the unacknowledged lease expires. After a server restart, polling workers reestablish contact or restart under a fresh identity if their registration expired. Queue and attempt state survive the server process.

## Faults and live data

The visitor API can request a bounded slowdown or controlled exit in the active run. The lab allows five crash requests per run, one pending at a time. The scheduler binds each request to a worker that renews a lease, marks the attempts held by that worker, and returns the command in its heartbeat response. The worker emits a crash log before it exits. The scheduler measures recovery when an affected job is reclaimed. Requests expire if a worker never renews an eligible lease. The server watches Kubernetes Deployments and pods with read-only RBAC. A controlled exit restarts the container inside its existing pod. A graceful scale-down uses SIGTERM, stops claims, and allows up to 35 seconds for in-flight work.

Run events are committed with affected rows. Per-experiment cursors order them by commit. The browser reads a snapshot, then consumes WebSocket updates with replay. The latest run’s timeline remains available after reconnect. PostgreSQL prunes interactive events and inactive historical runs after seven days. Prometheus retains up to seven days and 1 GB of metric blocks. Tempo and Loki retain traces and logs for two days.

The lab uses one Kubernetes node and one PostgreSQL instance. Node and disk failure recovery depends on backups. The benchmark runner uses a separate cluster and only the fixed worker pool configuration.

## Inspect a run

The [runtime dashboard](http://localhost:8080/atlas/observability) plots Prometheus history for shared queue depth, retry and lease counts, replica health, resource usage, and public API latency. Kubernetes capacity is visible per pool. Individual personal workloads are scoped to the owner’s experiment.

The run inspector shows task inputs, committed output digests, scheduler events, and queue-to-claim percentiles. The Job assignments view groups attempts by worker and shows the claim, crash, lease expiry, and reassignment for affected jobs. Shared job records indicate whether the current user submitted the job. Public jobs receive trace context on their first claim and keep the trace ID across retries. Tempo provides the waterfall, and Loki provides structured scheduler and worker logs. The assignment history comes from PostgreSQL, so it remains visible when an interrupted worker cannot export its final span.
