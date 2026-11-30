import styles from "@/app/portfolio.module.css";

export function AtlasRuntimeFacts({ compact = false }: { compact?: boolean }) {
  return (
    <dl className={compact ? styles.compactFacts : styles.runtimeFacts}>
      <div>
        <dt>{compact ? "Autoscaled pods per pool" : "Replicas per pool"}</dt>
        <dd>2–10</dd>
      </div>
      <div>
        <dt>{compact ? "Jobs per pod" : "Concurrent jobs per pod"}</dt>
        <dd>4</dd>
      </div>
      <div>
        <dt>Worker lease</dt>
        <dd>5 s</dd>
      </div>
    </dl>
  );
}

export function AtlasArchitecture() {
  return (
    <div className={styles.architecture}>
      <h3>How the runtime works</h3>
      <figure className={styles.archDiagram}>
        <figcaption>Job submission, execution, and autoscaling</figcaption>
        <div className={styles.runtimeMap}>
          <div className={styles.diagramNode}>
            <strong>Browser</strong>
            <span>Next.js lab UI</span>
          </div>
          <span className={styles.diagramArrow} aria-hidden="true">
            →
          </span>
          <div className={styles.diagramNode}>
            <strong>Caddy</strong>
            <span>API and WebSocket routing</span>
          </div>
          <span className={styles.diagramArrow} aria-hidden="true">
            →
          </span>
          <div className={`${styles.diagramNode} ${styles.schedulerNode}`}>
            <strong>Go API &amp; scheduler</strong>
            <span>Dispatch, leases, and result commits</span>
          </div>
          <span className={styles.diagramArrow} aria-hidden="true">
            ⇄
          </span>
          <div className={styles.diagramNode}>
            <strong>PostgreSQL</strong>
            <span>Queue, attempts, and results</span>
          </div>
          <div className={styles.workerWire}>
            <strong>Go scheduler ⇄ worker pods</strong>
            <span>Claim · heartbeat · report result</span>
          </div>
          <div className={styles.clusterDiagram}>
            <h4>Kubernetes worker pools</h4>
            <div className={styles.workerPools}>
              <p>
                <strong>Shared</strong>
                <span>Default · all visitors</span>
              </p>
              <p>
                <strong>Personal</strong>
                <span>Opt-in private runs</span>
              </p>
            </div>
            <div className={styles.scalePath}>
              <span>Queue depth</span>
              <span aria-hidden="true">→</span>
              <span>KEDA / HPA</span>
              <span aria-hidden="true">→</span>
              <span>Pod replicas</span>
            </div>
          </div>
        </div>
      </figure>
      <AtlasRuntimeFacts />
      <details className={styles.archDetails}>
        <summary>Scaling, recovery, and telemetry</summary>
        <div className={styles.archPaths}>
          <div>
            <h4>Scheduling and autoscaling</h4>
            <p>
              Workers claim PostgreSQL rows with{" "}
              <code>FOR UPDATE SKIP LOCKED</code>. KEDA targets 25 queued jobs
              per pod, and Kubernetes uses a 60-second scale-down stabilization
              window.
            </p>
          </div>
          <div>
            <h4>Failure recovery</h4>
            <p>
              Heartbeats renew leases. An expired lease returns the job to the
              queue and the next claim advances its attempt epoch. PostgreSQL
              rejects stale completions and accepts one successful result per
              job.
            </p>
          </div>
          <div>
            <h4>Observability</h4>
            <p>
              WebSockets stream progress to the browser. OpenTelemetry sends
              spans to Tempo and pod logs to Loki. Prometheus tracks queue
              depth, worker capacity, and API latency.
            </p>
          </div>
        </div>
        <p className={styles.deploymentNote}>
          Local deployment uses one K3s node and one PostgreSQL instance.
        </p>
      </details>
    </div>
  );
}
