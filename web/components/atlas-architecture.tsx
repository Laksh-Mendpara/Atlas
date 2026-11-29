import styles from "@/app/portfolio.module.css";

export function AtlasArchitecture() {
  return (
    <div className={styles.architecture}>
      <h3>How the runtime works</h3>
      <figure className={styles.archDiagram}>
        <figcaption>From job submission to durable result</figcaption>
        <ol className={styles.jobPath}>
          <li>
            <strong>Browser</strong>
            <span>Next.js</span>
          </li>
          <li>
            <strong>Caddy</strong>
            <span>Gateway</span>
          </li>
          <li>
            <strong>Go scheduler</strong>
            <span>API · leases</span>
          </li>
          <li>
            <strong>PostgreSQL</strong>
            <span>Jobs · results</span>
          </li>
        </ol>
        <div className={styles.clusterDiagram}>
          <h4>Kubernetes</h4>
          <div className={styles.workerPools}>
            <p>
              <strong>Shared workers</strong>
              <span>Default · all visitors</span>
            </p>
            <p>
              <strong>Personal workers</strong>
              <span>Opt-in private runs</span>
            </p>
          </div>
          <p className={styles.scalePath}>
            Go scheduler ⇄ worker pods · claim / execute / commit
          </p>
          <p className={styles.scalePath}>
            Queue depth → KEDA → autoscaler → worker replicas
          </p>
        </div>
        <p className={styles.runtimeFlowNote}>
          Completed output is stored in PostgreSQL and shown with the job.
        </p>
      </figure>
      <dl className={styles.runtimeFacts}>
        <div>
          <dt>Replicas per pool</dt>
          <dd>2–10</dd>
        </div>
        <div>
          <dt>Concurrent jobs per pod</dt>
          <dd>4</dd>
        </div>
        <div>
          <dt>Worker lease</dt>
          <dd>5 s</dd>
        </div>
      </dl>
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
