import type { Metadata } from "next";
import Link from "next/link";
import { atlasSource } from "@/app/portfolio-content";
import { AtlasArchitecture } from "@/components/atlas-architecture";
import { BenchmarkHighlights } from "@/components/benchmark-highlights";
import styles from "@/components/reports.module.css";

export const metadata: Metadata = {
  title: "ATLAS Engineering Case Study",
  description:
    "A Go job scheduler built with PostgreSQL leases, epoch fencing, and queue-driven Kubernetes autoscaling.",
  alternates: { canonical: "/atlas/case-study" },
};

export default function CaseStudy() {
  return (
    <article className={`frame ${styles.page}`}>
      <p className="eyebrow">Engineering case study</p>
      <h1>ATLAS job scheduler</h1>
      <p>
        ATLAS runs short compute jobs on a Kubernetes worker pool. Job state
        lives in PostgreSQL, so a restarted scheduler can resume from the queue
        and a lost worker can be replaced without discarding its unfinished
        jobs.
      </p>
      <p className={styles.pageActions}>
        <Link className="button primary" href="/atlas">
          Run the live lab
        </Link>
        <Link className="button secondary" href="/atlas/demo">
          Watch recovery
        </Link>
        <a className="button secondary" href={atlasSource} download>
          Download source
        </a>
      </p>
      <AtlasArchitecture heading="h2" />
      <div className={styles.caseStudy}>
        <section>
          <h2>Why PostgreSQL for the queue?</h2>
          <p>
            A claim transaction picks eligible jobs with{" "}
            <code>FOR UPDATE SKIP LOCKED</code>, updates their ownership, and
            records attempts together. Completion writes the result and closes
            its attempt under the same job-row lock. The queue and its audit
            trail share one transaction boundary.
          </p>
          <p>
            Kafka would bring partitioned log replay and consumer groups. The
            application would still need a durable result store and a way to
            coordinate result writes with message offsets. Redis Streams could
            handle delivery and pending-entry reclamation, with separate
            decisions about persistence and atomically recording results.
            PostgreSQL keeps this deployment small. Frequent heartbeats and
            updates can add row contention, WAL traffic, and vacuum work as load
            grows.
          </p>
        </section>
        <section>
          <h2>Why leases and attempt epochs?</h2>
          <p>
            A worker owns a claim for five seconds and renews it with heartbeats
            while the attempt is active. If the worker exits or its renewal
            arrives too late, the scheduler expires the attempt and requeues the
            job. Each claim increments a per-job epoch. Completion checks the
            worker ID, epoch, job state, and lease under a row lock. A request
            from a stale attempt cannot overwrite a result.
          </p>
          <ol className={styles.stateFlow} aria-label="Recovery path">
            <li>Queued</li>
            <li>Running · attempt 1</li>
            <li>Lease expired</li>
            <li>Queued again</li>
            <li>Running · attempt 2</li>
            <li>Result committed</li>
          </ol>
          <p>
            Execution can repeat. The completion path can acknowledge a retry of
            a successful result for the same worker and epoch. The scheduler
            stops retrying after three attempts. Job handlers that write to an
            external service would need their own idempotency guarantees.
          </p>
        </section>
        <section>
          <h2>Why scale on queue depth?</h2>
          <p>
            A burst creates visible demand before the running pods finish enough
            work to keep up. KEDA reads the backlog per pool and publishes the
            metric to the Kubernetes HPA, targeting 25 queued jobs per pod
            across a range of 2–10 pods. Each worker has four execution slots. A
            60-second scale-down window helps absorb short gaps in arrivals. A
            queue-length target treats jobs as roughly equal in cost, so batches
            mixing workloads can show different p95 queue times.
          </p>
        </section>
        <section>
          <h2>What can fail, and what is measured?</h2>
          <p>
            The deployment uses one K3s node and one PostgreSQL instance.
            Results demonstrate process and worker recovery on that node. A host
            or database outage interrupts service for the cluster, and
            throughput is bounded by shared CPU, database capacity, and the
            scheduler’s request path.
          </p>
          <p>
            Benchmark reports state the workload, worker count, build, host, and
            job accounting. Traces show claims and completions per attempt,
            audit events record lease expiration, and Prometheus tracks runtime
            queue depth and API latency.
          </p>
          <BenchmarkHighlights />
        </section>
      </div>
    </article>
  );
}
