Yes. For ATLAS, **Grafana is a very good fit**, and I would use it internally while exposing selected observability data in your own frontend.

Grafana OSS is free and open source if you self-host it. Grafana Cloud also has a free tier, but with usage limits. Grafana’s current free Cloud tier includes metrics, logs, traces, profiles, frontend sessions, and k6 testing allowances; for a portfolio-scale project, that may be enough initially. [Grafana Labs](https://grafana.com/docs/grafana/latest/introduction/?utm_source=chatgpt.com)

A clean observability stack would be:

```text
ATLAS services
   |
   | OpenTelemetry
   v
OpenTelemetry Collector
   |
   +--> Prometheus / Mimir   metrics
   +--> Tempo               traces
   +--> Loki                logs
            |
            v
          Grafana
```

For distributed tracing specifically, Grafana Tempo is designed for storing and querying traces, and Grafana integrates directly with it. OpenTelemetry instrumentation can emit spans from your gateway, scheduler, database calls, and workers, and a collector can batch and forward those traces to Tempo. [Grafana Labs](https://grafana.com/docs/grafana/latest/datasources/tempo/?utm_source=chatgpt.com)

## What I would monitor

For the **website/API**:

```text
request rate
error rate
p50 latency
p95 latency
p99 latency
HTTP status codes
active users
```

For the **scheduler**:

```text
jobs queued
jobs running
scheduling latency
job completion rate
retry count
lease expirations
stale result rejections
```

For **workers**:

```text
worker count
ready workers
CPU
memory
active jobs
job execution latency
worker crashes
```

For **Kubernetes**:

```text
desired replicas
ready replicas
pending pods
pod restarts
scaling events
```

Then Grafana becomes your internal engineering control panel.

---

## Trace request is especially worth implementing

Suppose a user opens:

```text
laksh.dev
```

or submits an ATLAS workload.

Generate a trace ID:

```text
trace_id = 18f8ac...
```

Then propagate it through:

```text
Browser
   ↓
Gateway
   ↓
ATLAS API
   ↓
Scheduler
   ↓
PostgreSQL
   ↓
Worker
```

Your trace could look like:

```text
POST /api/jobs                    46 ms
│
├── authenticate                   2 ms
│
├── insert_job                     4 ms
│
├── scheduler.assign               8 ms
│   └── worker_selection           2 ms
│
└── worker.execute                27 ms
```

Grafana + Tempo can already visualize that very well. [Grafana Labs](https://grafana.com/docs/grafana/latest/datasources/tempo/?utm_source=chatgpt.com)

But I **wouldn't simply embed the entire Grafana UI as your portfolio experience**.

## Better architecture

Use Grafana for yourself:

```text
grafana.laksh.dev
```

with full dashboards for:

```text
metrics
logs
traces
debugging
alerts
```

Then create your own polished ATLAS observability frontend for visitors.

For example:

```text
ATLAS / TRACE

Request
POST /api/experiments

Total
42.8 ms

Gateway       ███             4.1 ms
Database      ████            5.4 ms
Scheduler     ██████          8.2 ms
Worker        ████████████   24.1 ms
```

Then:

```text
[Open complete trace]
```

can optionally take an interested engineer to Grafana.

That gives you both:

**professional observability tooling + custom engineering UX.**

---

## Can you show the same data on your own frontend?

Absolutely.

And that's what I recommend.

Your services already produce metrics and traces. Grafana doesn't "own" the data; it queries your observability backends.

Conceptually:

```text
                     ┌── Grafana
                     │
Prometheus / Tempo ──┤
                     │
                     └── ATLAS frontend/API
```

So both can display the same underlying telemetry.

For normal metrics, your backend might query Prometheus:

```text
rate(atlas_jobs_completed_total[1m])
```

and return:

```json
{
  "throughput": 4821
}
```

Then your frontend renders it however you want.

Similarly for a trace:

```text
GET /api/traces/{traceID}
```

Your ATLAS server queries Tempo, simplifies the result, and gives the frontend only the spans you want to expose.

I prefer:

```text
Browser
   ↓
ATLAS backend
   ↓
Tempo / Prometheus
```

rather than letting the browser query your observability infrastructure directly.

That keeps credentials and internal infrastructure hidden.

---

# Page latency deserves two different measurements

This distinction is important.

### Backend latency

OpenTelemetry tells you things such as:

```text
GET /projects
server duration = 42 ms
```

But that's **not the same as how long the website felt to the user**.

For frontend performance, measure browser metrics such as:

```text
TTFB
LCP
INP
CLS
resource timings
navigation timings
```

Then send those measurements to your telemetry backend.

You could show:

```text
REAL USER PERFORMANCE

LCP
1.08 s

INP
71 ms

TTFB
184 ms

API p95
43 ms
```

This is considerably better than only showing server latency.

Grafana Cloud currently also includes an allowance for frontend observability sessions in its free tier. [Grafana Labs](https://grafana.com/oss/grafana/?utm_source=chatgpt.com)

---

# Should you embed Grafana panels?

Technically yes.

Grafana OSS supports embedding panels using iframes; users normally need Grafana authentication unless anonymous access is enabled. Grafana Cloud does **not** support panel embedding/anonymous access in the same way, according to Grafana's current docs. [Grafana Labs](https://grafana.com/docs/grafana/latest/visualizations/dashboards/share-dashboards-panels/?pg=how-to-embed-grafana-dashboards-into-web-applications\&plcmt=in-text\&utm_source=chatgpt.com)

So with self-hosted OSS you could do:

```text
ATLAS page
    |
    └── iframe → Grafana panel
```

But I would use that sparingly.

For your project:

**Internal monitoring: Grafana**

**Public product UI: your frontend**

That's better engineering and better presentation.

---

# Self-hosted option

You can run the entire stack yourself:

```text
Kubernetes

├── atlas-server
├── atlas-worker
├── PostgreSQL
│
├── OpenTelemetry Collector
├── Prometheus
├── Tempo
├── Loki
└── Grafana
```

Software license cost:

**₹0 for the OSS components.**

But there is still infrastructure cost: CPU, RAM, disk, and storage. Grafana explicitly distinguishes free OSS licensing from the operational cost of running it yourself. [Grafana Labs](https://grafana.com/docs/learning-hub/which-grafana/02-understand-your-options/03-grafana-oss/?utm_source=chatgpt.com)

For a small portfolio, you can keep retention very short, for example:

```text
metrics: 7–14 days
traces: 1–3 days
logs: 1–3 days
```

That dramatically reduces storage.

---

# What I recommend for ATLAS

I would use:

```text
OpenTelemetry
      |
      v
OTel Collector
      |
      +---- Prometheus
      |
      +---- Tempo
      |
      +---- Loki
                |
                v
              Grafana
```

And expose only a carefully selected subset publicly:

### Homepage

```text
Current API p95
System status
Active workers
```

### Experiment page

```text
queue depth
workers
throughput
job latency
```

### Trace page

```text
request waterfall
span timings
worker assignment
database operations
```

### Benchmark page

```text
p50 / p95 / p99
throughput
worker count
failure recovery
```

Then provide an optional:

```text
[View raw Grafana dashboard]
```

for engineers who want to dig deeper.

That combination is stronger than either extreme: **don't rebuild Grafana, but also don't make your portfolio just a Grafana iframe.** Use Grafana as the real observability platform underneath, and build a curated ATLAS experience on top of the same telemetry.
