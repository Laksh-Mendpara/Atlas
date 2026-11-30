import Link from "next/link";
import baseline from "@/app/atlas/benchmarks/baseline.json";
import styles from "@/app/portfolio.module.css";

const [throughput, recovery] = baseline;
const duplicateCommits = baseline.reduce(
  (sum, run) => sum + run.duplicateCommits,
  0,
);

export function BenchmarkHighlights() {
  const numbers = new Intl.NumberFormat("en-US");
  return (
    <div className={styles.benchmarkHighlights}>
      <Link href="/atlas/benchmarks">Recorded benchmark results</Link>
      <dl>
        <div>
          <dt>Throughput</dt>
          <dd>{throughput.throughput.toFixed(1)} jobs/s</dd>
        </div>
        <div>
          <dt>First job reclaimed</dt>
          <dd>{((recovery.recoveryMs ?? 0) / 1000).toFixed(2)} s</dd>
        </div>
        <div>
          <dt>Hash jobs completed</dt>
          <dd>
            {numbers.format(throughput.completed)} /{" "}
            {numbers.format(throughput.submitted)}
          </dd>
        </div>
        <div>
          <dt>Duplicate commits</dt>
          <dd>{duplicateCommits}</dd>
        </div>
      </dl>
    </div>
  );
}
