# ATLAS

ATLAS is my portfolio and a Go job scheduler running on Kubernetes. I built a live lab into the site so you can submit a batch, watch the worker pool scale, and crash a worker mid-job. The activity timeline shows when the lease expires, which worker takes over, and which attempt commits the result.

## Run locally

I run the whole stack through Docker Compose. You’ll need Docker with support for privileged Linux containers, the Compose plugin, and internet access for the first build. Compose handles Kubernetes, Go, Node.js, and Helm.

```sh
docker compose up
```

Watch for `ATLAS · Ready` in the bootstrap logs. Open the [portfolio](http://localhost:8080), [shared worker lab](http://localhost:8080/atlas), [jobs and activity](http://localhost:8080/atlas/experiment/shared/inspect), or [benchmarks](http://localhost:8080/atlas/benchmarks).

[Grafana](http://localhost:3001) uses the `admin` username and a generated cluster-local password. Run the following command in your own terminal to retrieve it.

```sh
docker compose exec -T k3s kubectl -n atlas get secret atlas-secrets -o 'go-template={{index .data "grafana-password" | base64decode}}{{"\n"}}'
```

For a detached start, use `docker compose up -d` and follow `docker compose logs -f bootstrap`. After source edits, rerun `docker compose up -d` to rebuild and deploy. Normal shutdown is `docker compose down`, which preserves the cluster and application data. Deleting the named volumes also deletes the database and telemetry.

| Setting | Default |
|---|---|
| `ATLAS_COMPOSE_SUBNET`, `ATLAS_NODE_IP` | `172.29.230.0/24` and `172.29.230.10`. Set both before the first start if the subnet overlaps another local network. |
| `ATLAS_WEB_PORT` | `8080` on loopback |
| `ATLAS_GRAFANA_PORT` | `3001` on loopback |
| `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` | Optional. Register the exact callback `http://localhost:8080/api/auth/github/callback` for local use. |
| `ATLAS_RESUME_PATH` | Optional override. The bundled SWE résumé is served by default. To use another PDF, add it to `web/public` and supply its site path. |

### Recover a Compose node password mismatch

The `k3s-node` volume preserves the node password across container replacements. If an existing Compose cluster reports `NodePasswordValidationFailed` with `hash does not match`, start K3s with the updated Compose file. Once its API responds, remove the stale registration secret for the single Compose node. K3s recreates it using the password in the new volume.

```sh
docker compose up -d k3s
docker compose exec -T k3s kubectl get --raw=/readyz
docker compose exec -T k3s kubectl -n kube-system delete secret atlas-k3s.node-password.k3s
docker compose restart k3s
docker compose up -d
docker compose logs -f bootstrap
```

Wait for `ATLAS · Ready` before checking `curl -fsS http://127.0.0.1:8080/readyz`. This recovery keeps the existing cluster and database volumes.

## How I built ATLAS

Compose starts K3s, BuildKit, and a private registry. Bootstrap builds the images, installs KEDA, runs the PostgreSQL migrations, and waits for the rollout. The app and its monitoring stack run as Kubernetes pods. I use Caddy to route Next.js, the Go API, and WebSockets through the same origin.

The lab opens on the shared pool. You can also start a personal experiment with results tied to your session. Both worker Deployments start automatically. Each pod gets its pool and identity through the Downward API, registers with the scheduler and heartbeats every second. Each pool has a minimum of two replicas, a maximum of ten, and a KEDA target of 25 queued jobs per worker. The personal pool admits one run at a time. The shared lab accepts contributions up to the run cap.

The default workload is 100 graph jobs paced to at least five seconds per attempt. Each run allows five crash requests, one pending at a time. Job assignments shows the worker process, crash attribution, lease expiration, and reassignment for each job.

I keep the queue, attempt epochs, leases, results, and event feed in PostgreSQL. A crash request goes to the next worker that renews an active lease. Kubernetes restarts the container, and the scheduler independently expires and reassigns its existing leases. Each completion must match the current worker, epoch, and unexpired lease. See [the architecture and failure model](docs/architecture.md) for transaction boundaries and recovery behavior.

```sh
docker compose exec -T k3s kubectl -n atlas get pods,deployments,hpa
docker compose logs --tail 50 bootstrap
docker compose run --rm --no-deps ops smoke
```

The smoke test uses a personal slot to run the 500-job scenario and checks scale-up, two worker crashes, attempt reassignment, traces, and scale-down. It requires an idle personal pool.

## Test in Docker

```sh
docker compose up -d --wait test-db
docker compose run --rm --no-deps \
  -e ATLAS_TEST_DATABASE_URL='postgres://atlas_test:atlas_test@test-db:5432/atlas_test?sslmode=disable' \
  go-tool go test -p 4 ./...
docker compose run --rm --no-deps node-tool sh -c 'npm ci && npm run build'
docker compose stop test-db
```

On Linux, set `ATLAS_UID` and `ATLAS_GID` to your user and group IDs if they differ from 1000.

## Benchmarks and deployment

I run benchmarks in a separate Compose project so they have their own worker pool. The [benchmark guide](docs/benchmarks.md) has the commands and measurement details. For the public VM, I use the [deployment runbook](docs/deployment.md) for TLS, off-VM backups, and private Grafana access.

## Contact form

Set `ATLAS_CONTACT_EMAIL` to your Gmail address and
`ATLAS_CONTACT_APP_PASSWORD` to its Gmail app password in the local `.env`.
The address receives every message and also authenticates as its sender.
The visitor's email appears in the message body and as Reply-To. The server connects to
`smtp.gmail.com:465` over TLS. The deployment needs outbound TCP 465.

For production deployment, pass the same private env file with
`docker compose --env-file .env -f deploy/production.compose.yaml run --rm --build deploy`.
Keep the app password out of source control.

## Monitor logs

The Go scheduler and workers emit structured JSON to stdout. Configure
`ATLAS_LOG_LEVEL` in `.env` and redeploy to change the minimum severity.
The default is `INFO`. Use `DEBUG` to include routine internal requests such
as worker polling and heartbeats.

HTTP logs include the route template, status, elapsed milliseconds and a
generated request ID returned in the `X-Request-ID` response header. A trace
ID is included when the request is traced. Contact delivery logs record the
outcome and request ID. Request payloads, query strings, contact addresses,
and SMTP credentials are omitted from these records. Caddy emits JSON access
logs with request details and response headers removed.

I use Loki in Grafana Explore for logs across the ATLAS namespace. For a
specific run or job, I start with the job inspector. If the collector itself
is having trouble, I check its logs with kubectl.

```text
{k8s_namespace_name="atlas", k8s_container_name="server"} | json | level="ERROR"
{k8s_namespace_name="atlas", k8s_container_name="server"} | json | request_id="REQUEST_ID"
{k8s_namespace_name="atlas", k8s_container_name="worker"} | json | atlas_observation="true"
```

Loki retains logs for 48 hours. Compose infrastructure and bootstrap
diagnostics remain available through `docker compose logs`.

```sh
docker compose logs --tail 100 bootstrap k3s buildkit registry
docker compose exec -T k3s kubectl -n atlas logs deploy/atlas-server --tail=100
docker compose exec -T k3s kubectl -n atlas logs deploy/otel --tail=100
```

## Analytics

I use Umami Cloud to see how people find and use the site. Set
`NEXT_PUBLIC_UMAMI_WEBSITE_ID` in `.env` for Compose builds or as a GitHub
Actions repository variable for release images. The web build reads the ID,
and tracking is limited to the production domain.
