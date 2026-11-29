# Deploy to a single VM

Use a Linux VM with native K3s 1.35, 80 and 443 available for Caddy, and Docker for the deploy container. Install K3s with Traefik disabled and keep its bundled ServiceLB and local path provisioner enabled. Point your DNS name at the VM. Use firewall rules to accept 80 and 443 publicly and restrict SSH and Kubernetes administrative access.

The GitHub workflow tests changes in Docker and publishes the three release images to GHCR. The deploy container requires those images by digest. For private images, configure `ghcr.io` in the VM’s `/etc/rancher/k3s/registries.yaml` with read-only registry credentials.

## Supply configuration

Create the `atlas` namespace and a namespaced Kubernetes Secret named `atlas-secrets` using your secret management process. Use the keys listed below.

| Key | Value |
|---|---|
| `postgres-password` | A strong password for the initial PostgreSQL user |
| `database-url` | `postgres://atlas:ENCODED_PASSWORD@postgres:5432/atlas?sslmode=disable` |
| `shared-token` | A generated random token |
| `personal-token` | A different generated random token |
| `benchmark-token` | A generated random token, even though benchmark endpoints are disabled |
| `grafana-password` | Grafana’s initial admin password |

For optional GitHub OAuth, provide `atlas-github` with keys `client-id` and `client-secret`, and register `https://YOUR_DOMAIN/api/auth/github/callback`. The live site works in guest mode without these values.

On the VM, set `ATLAS_ORIGIN` to your HTTPS origin and `ATLAS_WEB_IMAGE`, `ATLAS_SERVER_IMAGE`, and `ATLAS_WORKER_IMAGE` to the GHCR image references from the workflow summary. Set `ATLAS_KUBECONFIG` if it differs from `/etc/rancher/k3s/k3s.yaml`. Then run the deploy container.

```sh
docker compose -f deploy/production.compose.yaml run --rm --build deploy
```

The deploy container installs KEDA, migrates the database, and rolls out by image digest. Caddy provisions HTTPS through ServiceLB. Verify TLS, routes, the guest demo, and the HPA before sharing the URL.

## Operate the VM

Use SSH with a local port-forward, then `kubectl -n atlas port-forward service/grafana 3001:3000` on the VM, to reach Grafana. Caddy is the public service. Keep the registry, database, Kubernetes control plane, and telemetry ports private.

Use the PostgreSQL pod’s `pg_dump -U atlas -d atlas -Fc` through kubectl and save backups to encrypted off-VM storage. Also preserve the deployment configuration and required secrets. Restore a backup to a disposable cluster and verify the database and worker registration before opening the restored service to visitors. Use the preceding image digests for an application rollback when the current schema is compatible.
