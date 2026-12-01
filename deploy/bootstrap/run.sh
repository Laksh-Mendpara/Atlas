#!/bin/sh
set -eu

work=$(mktemp -d)
cleanup() { rm -rf "$work"; }
trap cleanup EXIT
chmod 700 "$work"
if [ -z "${KUBECONFIG:-}" ]; then
  sed 's|https://127.0.0.1:6443|https://k3s:6443|' /kubeconfig/config > "$work/kubeconfig"
  chmod 600 "$work/kubeconfig"
  export KUBECONFIG="$work/kubeconfig"
fi

step() { printf '\nATLAS · %s\n' "$*" >&2; }
namespace=atlas

benchmark() {
  if [ "$(kubectl -n "$namespace" get cm atlas-runtime -o jsonpath='{.data.ATLAS_MODE}')" != benchmark ]; then
    echo "The benchmark runner requires a separate ATLAS_MODE=benchmark Compose project." >&2
    exit 1
  fi
  image=$(kubectl -n "$namespace" get deploy atlas-server -o jsonpath='{.spec.template.spec.containers[0].image}')
  runner="atlas-benchmark-$(openssl rand -hex 4)"
  arguments=$(jq -cn '$ARGS.positional' --args -- "$@")
  jq -nc --arg name "$runner" --arg image "$image" --argjson arguments "$arguments" '{
    apiVersion:"v1",kind:"Pod",metadata:{name:$name,labels:{app:"atlas-benchmark"}},
    spec:{automountServiceAccountToken:false,restartPolicy:"Never",containers:[{
      name:"benchmark",image:$image,command:["/usr/local/bin/atlas-benchmark"],args:$arguments,
      env:[{name:"ATLAS_SERVER_URL",value:"http://atlas-server-internal:8081"},
           {name:"ATLAS_BENCHMARK_TOKEN",valueFrom:{secretKeyRef:{name:"atlas-secrets",key:"benchmark-token"}}}],
      resources:{requests:{cpu:"20m",memory:"24Mi"},limits:{memory:"128Mi"}}
    }]}
  }' | kubectl -n "$namespace" create -f - >&2
  trap 'kubectl -n "$namespace" delete pod "$runner" --ignore-not-found --wait=false >&2; cleanup' EXIT
  deadline=$(( $(date +%s) + 120 ))
  while :; do
    started=$(kubectl -n "$namespace" get pod "$runner" \
      -o jsonpath='{.status.containerStatuses[0].state.running.startedAt}{.status.containerStatuses[0].state.terminated.finishedAt}')
    [ -z "$started" ] || break
    if [ "$(date +%s)" -ge "$deadline" ]; then
      kubectl -n "$namespace" describe pod "$runner" >&2
      return 1
    fi
    sleep 1
  done
  kubectl -n "$namespace" logs -f "pod/$runner"
  for attempt in 1 2 3 4 5 6 7 8 9 10; do
    exit_code=$(kubectl -n "$namespace" get pod "$runner" -o jsonpath='{.status.containerStatuses[0].state.terminated.exitCode}')
    if [ -n "$exit_code" ]; then
      return "$exit_code"
    fi
    sleep 1
  done
  echo "The benchmark exited without a Kubernetes termination status." >&2
  return 1
}

case "${1:-deploy}" in
  benchmark) shift; benchmark "$@"; exit ;;
  import-benchmark)
    kubectl -n "$namespace" exec -i deploy/atlas-server -- /usr/local/bin/atlas-server import-benchmark
    exit ;;
  kubectl) shift; kubectl "$@"; exit ;;
  smoke) /bin/sh /source/deploy/bootstrap/smoke.sh "$work"; exit ;;
  deploy) ;;
  *) echo "Usage: atlas-bootstrap [deploy|benchmark|import-benchmark|kubectl|smoke]" >&2; exit 2 ;;
esac

phase=cluster
failed() {
  code=$?
  if [ "$code" -ne 0 ]; then
    printf '\nATLAS bootstrap failed during %s.\n' "$phase" >&2
    kubectl -n "$namespace" get pods,pvc,hpa --request-timeout=5s >&2 || true
    kubectl -n "$namespace" get events --sort-by=.lastTimestamp --request-timeout=5s 2>/dev/null | tail -18 >&2
  fi
  cleanup
  exit "$code"
}
trap failed EXIT
mode=${ATLAS_MODE:-local}
origin=${ATLAS_ORIGIN:?ATLAS_ORIGIN is required}
case "$mode" in
  local|benchmark) caddy_site=:8080 ;;
  production)
    case "$origin" in
      https://*) caddy_site=$origin ;;
      *) echo "Production ATLAS_ORIGIN must use HTTPS." >&2; exit 2 ;;
    esac ;;
  *) echo "Unknown ATLAS_MODE: $mode" >&2; exit 2 ;;
esac

phase=build
build_image() {
  name=$1
  dockerfile=$2
  shift 2
  step "Build and publish $name"
  buildctl --addr unix:///run/buildkit/buildkitd.sock build --progress plain \
    --frontend dockerfile.v0 --local context=/source --local dockerfile=/source \
    --opt "filename=$dockerfile" "$@" \
    --output "type=image,name=registry:5000/$name:local,push=true,registry.insecure=true" \
    --metadata-file "$work/$name.json" >&2
  printf 'registry:5000/%s@%s' "$name" "$(jq -er '."containerimage.digest"' "$work/$name.json")"
}

if [ "$mode" = production ]; then
  : "${ATLAS_WEB_IMAGE:?Provide ATLAS_WEB_IMAGE by digest}"
  : "${ATLAS_SERVER_IMAGE:?Provide ATLAS_SERVER_IMAGE by digest}"
  : "${ATLAS_WORKER_IMAGE:?Provide ATLAS_WORKER_IMAGE by digest}"
  for image in "$ATLAS_WEB_IMAGE" "$ATLAS_SERVER_IMAGE" "$ATLAS_WORKER_IMAGE"; do
    case "$image" in *@sha256:*) ;; *) echo "Release images must be referenced by digest." >&2; exit 2 ;; esac
  done
  web_image=$ATLAS_WEB_IMAGE
  server_image=$ATLAS_SERVER_IMAGE
  worker_image=$ATLAS_WORKER_IMAGE
else
  server_image=$(build_image atlas-server deploy/go.Dockerfile --opt target=server)
  worker_image=$(build_image atlas-worker deploy/go.Dockerfile --opt target=worker)
  web_image=$(build_image atlas-web web/Dockerfile \
    --opt "build-arg:NEXT_PUBLIC_PORTFOLIO_RESUME_PATH=${ATLAS_RESUME_PATH:-}" \
    --opt "build-arg:NEXT_PUBLIC_UMAMI_WEBSITE_ID=${NEXT_PUBLIC_UMAMI_WEBSITE_ID:-}")
fi

phase=render
cp -R /source/deploy/kubernetes "$work/manifests"
mkdir "$work/manifests/release"
config_hash=$(printf '%s\n%s\n%s\n%s\n%s\n' "$mode" "$origin" "${GITHUB_OAUTH_CLIENT_ID:-}" "${GITHUB_OAUTH_CLIENT_SECRET:-}" "${ATLAS_LOG_LEVEL:-INFO}" | sha256sum | cut -d ' ' -f 1)
if [ -n "${ATLAS_CONTACT_EMAIL:-}${ATLAS_CONTACT_APP_PASSWORD:-}" ] || [ "$mode" != production ]; then
  contact_hash=$(printf '%s\n%s\n' "${ATLAS_CONTACT_EMAIL:-}" "${ATLAS_CONTACT_APP_PASSWORD:-}" | sha256sum | cut -d ' ' -f 1)
  config_hash=$(printf '%s\n%s\n' "$config_hash" "$contact_hash" | sha256sum | cut -d ' ' -f 1)
fi
worker_log_hash=$(printf '%s\n' "${ATLAS_LOG_LEVEL:-INFO}" | sha256sum | cut -d ' ' -f 1)
gateway_hash=$(sha256sum "$work/manifests/base/gateway.yaml" | cut -d ' ' -f 1)
jq -n --arg mode "$mode" --arg web "$web_image" --arg server "$server_image" --arg worker "$worker_image" \
  --arg hash "$config_hash" --arg gatewayHash "$gateway_hash" --arg workerLogHash "$worker_log_hash" '
  {
    apiVersion:"kustomize.config.k8s.io/v1beta1",kind:"Kustomization",resources:[("../"+$mode)],
    images: ([$web,$server,$worker] | to_entries | map({
      name:(["atlas-web","atlas-server","atlas-worker"][.key]),
      newName:(.value|split("@")[0]),digest:(.value|split("@")[1])
    })),
    patches: (["atlas-server","caddy","atlas-worker-shared","atlas-worker-personal"] | map({
      target:{kind:"Deployment",name:.},
      patch:([{
        op:"add",path:"/spec/template/metadata/annotations",
        value:(if . == "caddy" then {"atlas/config-hash":$hash, "atlas/gateway-hash":$gatewayHash}
          elif . == "atlas-server" then {"atlas/config-hash":$hash}
          else {"atlas/log-config-hash":$workerLogHash} end)
      }]|tostring)
    }))
  }' > "$work/manifests/release/kustomization.yaml"
kubectl kustomize "$work/manifests/release" > "$work/release.yaml"

phase=secrets
step "Prepare namespace and runtime configuration"
kubectl apply -f "$work/manifests/base/namespace.yaml"
if ! kubectl -n "$namespace" get secret atlas-secrets >/dev/null 2>&1; then
  if [ "$mode" = production ]; then
    echo "Create atlas-secrets before deploying the public environment." >&2
    exit 1
  fi
  password=$(openssl rand -hex 24)
  cat > "$work/secrets.env" <<VALUES
postgres-password=$password
database-url=postgres://atlas:$password@postgres:5432/atlas?sslmode=disable
shared-token=$(openssl rand -hex 32)
personal-token=$(openssl rand -hex 32)
benchmark-token=$(openssl rand -hex 32)
grafana-password=$(openssl rand -hex 16)
VALUES
  kubectl -n "$namespace" create secret generic atlas-secrets --from-env-file="$work/secrets.env"
fi
if [ "$mode" != production ] || [ -n "${GITHUB_OAUTH_CLIENT_ID:-}" ]; then
  printf 'client-id=%s\nclient-secret=%s\n' "${GITHUB_OAUTH_CLIENT_ID:-}" "${GITHUB_OAUTH_CLIENT_SECRET:-}" > "$work/github.env"
  kubectl -n "$namespace" create secret generic atlas-github --from-env-file="$work/github.env" \
    --dry-run=client -o yaml | kubectl apply --server-side -f -
fi
kubectl -n "$namespace" create configmap atlas-runtime \
  --from-literal="ATLAS_LOG_LEVEL=${ATLAS_LOG_LEVEL:-INFO}" --from-literal="ATLAS_MODE=$mode" --from-literal="ATLAS_ORIGIN=$origin" --from-literal="ATLAS_CADDY_SITE=$caddy_site" \
  --dry-run=client -o yaml | kubectl apply --server-side -f -

if [ -n "${ATLAS_CONTACT_EMAIL:-}${ATLAS_CONTACT_APP_PASSWORD:-}" ] || [ "$mode" != production ]; then
  printf 'email=%s\napp-password=%s\n' "${ATLAS_CONTACT_EMAIL:-}" "${ATLAS_CONTACT_APP_PASSWORD:-}" > "$work/contact.env"
  kubectl -n "$namespace" create secret generic atlas-contact --from-env-file="$work/contact.env" \
    --dry-run=client -o yaml | kubectl apply --server-side -f -
fi

phase=keda
if [ "$mode" != benchmark ]; then
  step "Install KEDA and wait for its metrics API"
  helm upgrade --install keda keda --repo https://kedacore.github.io/charts --version 2.21.1 \
    --namespace keda --create-namespace --wait --timeout 7m
  kubectl wait apiservice/v1beta1.external.metrics.k8s.io --for=condition=Available --timeout=120s
fi

phase=database
step "Start PostgreSQL and apply migrations"
kubectl -n "$namespace" apply --server-side --field-manager=atlas -f "$work/manifests/base/database.yaml"
if ! kubectl -n "$namespace" rollout status sts/postgres --timeout=240s; then
  kubectl -n "$namespace" describe pod postgres-0 >&2 || true
  kubectl -n "$namespace" logs postgres-0 --tail=80 >&2 || true
  exit 1
fi
migration="atlas-migrate-$(openssl rand -hex 7)"
jq -n --arg name "$migration" --arg image "$server_image" '{
  apiVersion:"batch/v1",kind:"Job",metadata:{name:$name},spec:{backoffLimit:2,activeDeadlineSeconds:90,ttlSecondsAfterFinished:86400,
    template:{metadata:{labels:{app:"atlas-migrate"}},spec:{restartPolicy:"Never",automountServiceAccountToken:false,
      containers:[{name:"migrate",image:$image,args:["migrate"],
        env:[{name:"DATABASE_URL",valueFrom:{secretKeyRef:{name:"atlas-secrets",key:"database-url"}}}]}]
    }}
  }
}' | kubectl -n "$namespace" apply --server-side --field-manager=atlas -f -
if ! kubectl -n "$namespace" wait --for=condition=complete "job/$migration" --timeout=110s; then
  kubectl -n "$namespace" logs "job/$migration" >&2 || true
  exit 1
fi

phase=rollout
step "Deploy the website, API, workers and observability"
kubectl apply --server-side --field-manager=atlas -f "$work/release.yaml"
if [ "$mode" != benchmark ]; then
  kubectl apply --server-side --field-manager=atlas -f "$work/manifests/scaling/workers.yaml"
  for pool in shared personal; do
    autoscaler="hpa/keda-hpa-atlas-worker-$pool"
    kubectl -n "$namespace" wait --for=create "$autoscaler" --timeout=90s
    kubectl -n "$namespace" wait --for=condition=ScalingActive "$autoscaler" --timeout=240s
  done
fi
for deployment in atlas-server atlas-web caddy atlas-worker-shared atlas-worker-personal otel prometheus tempo loki grafana; do
  kubectl -n "$namespace" rollout status "deploy/$deployment" --timeout=240s
done

phase=health
if [ "$mode" != production ]; then
  curl --fail --silent --show-error --retry 12 --retry-all-errors --retry-delay 2 http://k3s:30080/ -o /dev/null
  curl --fail --silent --show-error --retry 12 --retry-all-errors --retry-delay 2 http://k3s:30080/readyz -o /dev/null
  curl --fail --silent --show-error --retry 12 --retry-all-errors --retry-delay 2 http://k3s:30300/api/health -o /dev/null
fi
step "Ready · $origin"
