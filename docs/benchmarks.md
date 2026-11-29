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
