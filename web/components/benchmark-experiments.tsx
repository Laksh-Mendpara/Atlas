import type { Report } from "./lab-api";
import styles from "./reports.module.css";
import experiments from "@/app/atlas/benchmarks/experiments.json";

type ScalingReport = Report & {
  meanWorkerCpuPctOfOneCore: number | null;
  outcome: string;
};

type RecoveryReport = {
  scenario: string;
  injection: string;
  outcome: string;
  submitted: number;
  completed: number;
  failed: number;
  unfinished: number;
  duplicateCommits: number;
  expiredAttempts: number | null;
  unavailablePolls: number | null;
};

const scaling: ScalingReport[] = experiments.scaling;
const recovery: RecoveryReport[] = experiments.recovery;

export function BenchmarkExperiments() {
  const build = scaling[0];
  return (
    <>
      <section id="scaling" className={styles.experiment}>
        <h2>Worker scaling</h2>
        <p>
          Each fixed-size pool processed 1,500 medium SHA-256 jobs without
          pacing or autoscaling. CPU is the average per worker as a percentage
          of one logical core, calculated from container CPU time over the run
          and the surrounding samples. Each worker was capped at half a core.
          Container counters update independently, so CPU averages include some
          time outside the workload. Each row is one measured run.
        </p>
        {build && (
          <p>
            {build.machine} · Build{" "}
            <code title={build.commit}>{build.commit.slice(0, 12)}</code>
          </p>
        )}
        <div
          className={styles.tableScroll}
          tabIndex={0}
          role="region"
          aria-label="Worker scaling results"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Workers</th>
                <th scope="col">Jobs/s</th>
                <th scope="col">p95 queue wait</th>
                <th scope="col">Mean worker CPU</th>
                <th scope="col">Completed</th>
                <th scope="col">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {scaling.map((run) => (
                <tr key={run.id}>
                  <th scope="row">{run.workers}</th>
                  <td>{run.throughput.toFixed(1)}</td>
                  <td>{(run.p95Ms / 1000).toFixed(2)} s</td>
                  <td>
                    {run.meanWorkerCpuPctOfOneCore === null
                      ? "Unavailable"
                      : `${run.meanWorkerCpuPctOfOneCore.toFixed(1)}%`}
                  </td>
                  <td>
                    {run.completed} / {run.submitted}
                  </td>
                  <td>{run.outcome}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section id="faults" className={styles.experiment}>
        <h2>Recovery tests</h2>
        <p>
          The cluster tests used one node, four shared workers, and 192 paced
          graph jobs per run. The duplicate-completion check ran separately
          against PostgreSQL in the integration suite.
        </p>
        <div className={styles.faultResults}>
          {recovery.map((run) => (
            <article key={run.scenario} className={styles.report}>
              <div className={styles.title}>
                <h3>{run.scenario}</h3>
              </div>
              <p>{run.injection}</p>
              <dl>
                <div>
                  <dt>Completed</dt>
                  <dd>
                    {run.completed} / {run.submitted}
                  </dd>
                </div>
                <div>
                  <dt>Failed / unfinished</dt>
                  <dd>
                    {run.failed} / {run.unfinished}
                  </dd>
                </div>
                <div>
                  <dt>Duplicate commits</dt>
                  <dd>{run.duplicateCommits}</dd>
                </div>
                {run.expiredAttempts !== null && (
                  <div>
                    <dt>Expired attempts</dt>
                    <dd>{run.expiredAttempts}</dd>
                  </div>
                )}
                {run.unavailablePolls !== null && (
                  <div>
                    <dt>Failed status polls</dt>
                    <dd>{run.unavailablePolls}</dd>
                  </div>
                )}
              </dl>
              <p className={styles.testOutcome}>{run.outcome}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
