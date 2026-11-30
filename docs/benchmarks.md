# Measure ATLAS

Start an isolated cluster with a fixed shared pool of eight workers. The personal pool remains idle. Visitor mutations and KEDA are disabled in this project.

```sh
docker compose --env-file deploy/benchmark.env -p atlas-bench up -d
docker compose --env-file deploy/benchmark.env -p atlas-bench logs -f bootstrap
```

Once bootstrap reports ready, use the actual image source commit and describe the Docker host and CPU/RAM allocation. Keep the two measurements separate.

```sh
mkdir -p benchmark-results
docker compose --env-file deploy/benchmark.env -p atlas-bench run --rm -T --no-deps ops benchmark \
  -jobs 100000 -kind hash -intensity medium -commit YOUR_COMMIT -machine 'CPU and memory allocation' \
  > benchmark-results/throughput.json
docker compose --env-file deploy/benchmark.env -p atlas-bench run --rm -T --no-deps ops benchmark \
  -jobs 128 -kind compression -intensity medium -crash -commit YOUR_COMMIT -machine 'CPU and memory allocation' \
  > benchmark-results/recovery.json
```

The runner starts a temporary pod with the built benchmark binary and internal API credentials. It emits JSON and exits unsuccessfully if job accounting or crash recovery fails. Queue-to-claim percentiles measure time from job creation to first claim. Recovery measures command delivery to the first reclaimed job from the crashed worker.

The portfolio includes two reference reports in `web/app/atlas/benchmarks/baseline.json`. They are the original outputs for a 10,000-job hash run and a 128-job paced compression recovery run. Their build field contains the digest of the benchmark server image used for those measurements.

Publish a measured result to the local portfolio database after reviewing the report.

```sh
docker compose run --rm -T --no-deps ops import-benchmark < benchmark-results/throughput.json
```

Stop the isolated cluster with `docker compose --env-file deploy/benchmark.env -p atlas-bench down`.

## Worker scaling and fault tests

The published scaling sweep uses the isolated benchmark project and one run
per fixed pool size (1, 2, 4, and 8 replicas). Scale the shared worker
deployment, wait for it to roll out, and use the same build and workload for
every size.

```sh
docker compose --env-file deploy/benchmark.env -p atlas-bench exec -T k3s \
  kubectl -n atlas scale deployment/atlas-worker-shared --replicas=4
docker compose --env-file deploy/benchmark.env -p atlas-bench exec -T k3s \
  kubectl -n atlas rollout status deployment/atlas-worker-shared
docker compose --env-file deploy/benchmark.env -p atlas-bench run --rm -T --no-deps ops benchmark \
  -jobs 1500 -kind hash -intensity medium -commit YOUR_BUILD -machine 'CPU and memory allocation'
```

For CPU, sample `/api/v1/nodes/atlas-k3s/proxy/stats/summary` immediately
before and after a run. For each shared worker present in both samples,
divide the change in `usageCoreNanoSeconds` by the elapsed nanoseconds
between its CPU timestamps. Average those per-worker ratios and multiply by
100 for percent of one logical core. The stored sample windows include the
runner setup and any delay from the kubelet counter refresh.

The cluster recovery tests wait for at least eight in-flight jobs and a
backlog before recreating the scheduler pod, stopping two active worker
containers together, or scaling PostgreSQL to zero and restoring it after a
five-second pause. Report observed status poll failures alongside final job
accounting. The separate `TestConcurrentClaimsAndFencedRecovery` integration
test submits both a stale completion and a duplicate completion. The
portfolio serves the measured data from
`web/app/atlas/benchmarks/experiments.json`. Each experiment uses one node
and a single PostgreSQL instance.
