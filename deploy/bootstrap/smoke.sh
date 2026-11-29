#!/bin/sh
set -eu
origin=$(kubectl -n atlas get cm atlas-runtime -o jsonpath='{.data.ATLAS_ORIGIN}')
gateway=$origin
connection="${origin#*://}:k3s:30080"
request() { curl --connect-to "$connection" "$@"; }
cookies="$1/cookies"
guest2="$1/other-cookies"
get() { request --fail --silent --show-error --max-time 8 -b "$cookies" "$gateway$1"; }
send() {
  request --fail-with-body --silent --show-error --max-time 8 -b "$cookies" -c "$cookies" \
    -H "Origin: $origin" -H 'Content-Type: application/json' -H "Idempotency-Key: $(openssl rand -hex 16)" \
    -d "$2" "$gateway$1"
}

for route in / /atlas /atlas/experiment /atlas/benchmarks /atlas/observability /atlas/experiment/shared/inspect /readyz; do
  request --fail --silent --show-error --max-time 8 "$gateway$route" -o /dev/null
done
curl --fail --silent --show-error --max-time 8 http://k3s:30300/api/health | jq -e '.database=="ok"' >/dev/null
send /api/session '{}' | jq -e '.user.name|startswith("guest-")' >/dev/null
experiment=$(send /api/experiments '{}' | jq -er .id)
head="/api/experiments/$experiment"
get "$head" | jq -e '.scale.ready==2 and .scale.desired==2' >/dev/null
request --fail --silent --show-error --max-time 8 -c "$guest2" -H "Origin: $origin" -d '' "$gateway/api/session" >/dev/null
status=$(request --silent --show-error --max-time 8 -b "$guest2" -o /dev/null -w '%{http_code}' "$gateway$head")
[ "$status" = 404 ]
status=$(request --silent --show-error --max-time 8 -b "$guest2" -o /dev/null -w '%{http_code}' "$gateway$head/inspect")
[ "$status" = 404 ]
request --http1.1 --silent --max-time 3 -b "$cookies" -D "$1/websocket-headers" -o "$1/websocket-frames" \
  -H "Origin: $origin" -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H "Sec-WebSocket-Key: $(openssl rand -base64 16)" \
  "$gateway/ws/experiments/$experiment?after=0" || true
grep -q '101 Switching Protocols' "$1/websocket-headers"
test -s "$1/websocket-frames"
printf 'Routes, Grafana, WebSocket snapshots, guest sessions and personal isolation passed.\n'

run=$(send "$head/jobs" '{"kind":"graph","intensity":"medium","count":500,"paced":true}' | jq -er .runId)
status=$(request --silent --show-error --max-time 8 -b "$guest2" -o /dev/null -w '%{http_code}' "$gateway$head/jobs?run=$run")
[ "$status" = 404 ]
scale_deadline=$(( $(date +%s) + 85 ))
while :; do
  state=$(get "$head")
  target=$(printf '%s' "$state" | jq -r 'if .scale.ready>2 then [.workers[]|select(.active>0)][0].id // "" else "" end')
  if [ -n "$target" ]; then
    printf 'Worker pool scaled to %s ready replicas.\n' "$(printf '%s' "$state" | jq .scale.ready)"
    break
  fi
  [ "$(date +%s)" -lt "$scale_deadline" ] || { printf '%s\n' "$state" >&2; exit 1; }
  sleep 1
done
send "$head/chaos/crash" "$(jq -nc --arg run "$run" '{runId:$run}')" >/dev/null
retry_deadline=$(( $(date +%s) + 25 ))
while :; do
  state=$(get "$head")
  if printf '%s' "$state" | jq -e '.crashCount==1 and .crashStatus=="recovered" and .running>0' >/dev/null; then
    break
  fi
  [ "$(date +%s)" -lt "$retry_deadline" ] || { printf '%s\n' "$state" >&2; exit 1; }
  sleep 1
done
send "$head/chaos/crash" "$(jq -nc --arg run "$run" '{runId:$run}')" >/dev/null
complete_deadline=$(( $(date +%s) + 150 ))
while :; do
  state=$(get "$head")
  if printf '%s' "$state" | jq -e '.crashCount==2 and .completed==500 and .failed==0 and .duplicateCommits==0 and .unaccounted==0 and .recoveryMs!=null' >/dev/null; then
    printf '%s\n' "$state" | jq '{runId,crashCount,completed,failed,duplicateCommits,unaccounted,recoveryMs}'
    break
  fi
  [ "$(date +%s)" -lt "$complete_deadline" ] || { printf '%s\n' "$state" >&2; exit 1; }
  sleep 2
done
get "$head/events" | jq -e --arg run "$run" '
  [.events[]|select(.runId==$run)|.kind] as $k |
  ["WORKER_CRASH_REQUESTED","WORKER_CRASH_SENT","CONTAINER_RESTARTED","LEASE_EXPIRED","JOB_REQUEUED","JOB_RECLAIMED"] - $k | length==0' >/dev/null
get "$head/jobs?run=$run" | jq -e '
  (.jobs|length)==500 and all(.jobs[]; .kind=="graph" and .paced and .status=="completed" and .attempts>0
  and .attempts==(.assignments|length) and .traceId!=null and (.assignments[-1].status=="completed")
  and (.seed|type)=="number" and (.result | test("^[a-f0-9]{64}$")))
  and ([.jobs[].assignments[]|select(.status=="expired" and .crashId)|.crashId]|unique|length)==2
  and any(.jobs[]; (.assignments[0].crashId!=null and .assignments[0].status=="expired"
    and .assignments[0].workerId!=.assignments[1].workerId))' >/dev/null
trace=$(get "$head/events" | jq -er '[.events[]|select(.traceId and .kind=="JOBS_SUBMITTED")][0].traceId')
trace_deadline=$(( $(date +%s) + 30 ))
while ! get "$head/traces/$trace" 2>/dev/null | jq -e '
  [.spans[].name] as $names |
  ["postgres.submit_jobs","scheduler.claim","worker.execute","postgres.commit_result"] - $names | length==0' >/dev/null; do
  [ "$(date +%s)" -lt "$trace_deadline" ] || exit 1
  sleep 2
done
printf 'Observed restart, lease expiry, reassignment and the distributed job trace.\n'
inspect=$(get "$head/inspect?run=$run")
printf '%s' "$inspect" | jq -e '
  .snapshot.completed==500 and .timing.expiredLeases>0 and .timing.p95Ms!=null
  and .logsAvailable and any(.logs[]; .event=="worker_crash_requested") and any(.logs[]; .event=="worker_crash")
  and any(.logs[]; .event=="lease_expired")' >/dev/null
recovery_trace=$(printf '%s' "$inspect" | jq -er '[.events[]|select(.kind=="LEASE_EXPIRED" and .traceId)][0].traceId')
get "$head/traces/$recovery_trace" | jq -e '
  .traceAvailable and .logsAvailable and any(.spans[]; .name=="scheduler.lease_expired")
  and any(.spans[]; .name=="worker.execute" and .service=="atlas-worker")
  and any(.logs[]; .event=="lease_expired")
  and any(.job.assignments[]; .crashId and .status=="expired")
  and any(.events[]; .kind=="JOB_RECLAIMED")' >/dev/null
get '/api/observability/metrics?range=15m' | jq -e '
  any(.series[]; .metric=="desired" and .pool=="personal" and (.points|length)>0)' >/dev/null
printf 'Run inspector, correlated Loki logs, recovered-job waterfall, and Prometheus history passed.\n'
down_deadline=$(( $(date +%s) + 115 ))
while :; do
  state=$(get "$head")
  if printf '%s' "$state" | jq -e '.scale.ready==2 and .scale.desired==2' >/dev/null; then
    printf 'Worker pool returned to two ready replicas.\n'
    break
  fi
  [ "$(date +%s)" -lt "$down_deadline" ] || { printf '%s\n' "$state" >&2; exit 1; }
  sleep 3
done
