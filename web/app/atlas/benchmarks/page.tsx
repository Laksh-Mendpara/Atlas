import type { Metadata } from "next";
import { BenchmarkExperiments } from "@/components/benchmark-experiments";
import { Reports } from "@/components/reports";
import style from "@/components/reports.module.css";
import baseline from "./baseline.json";

export const metadata: Metadata = {
  title: "ATLAS Benchmarks",
  description:
    "Measured ATLAS throughput, queue latency, worker scaling, and fault recovery on Docker and K3s.",
  alternates: { canonical: "/atlas/benchmarks" },
};

export default function Benchmarks() {
  return (
    <section className={`frame ${style.page}`}>
      <h1>Benchmarks</h1>
      <p>
        These measurements describe a single K3s node. The reference runs used
        eight fixed workers in an isolated Docker Compose cluster. The
        throughput test processed 10,000 hash jobs. The recovery test ran 128
        paced compression jobs and exited a worker while it had unfinished work.
      </p>
      <Reports baseline={baseline} />
      <dl className={style.method}>
        <div>
          <dt>Queue-to-claim</dt>
          <dd>
            Time from job submission to its first worker claim. p95 is the time
            that 95% of claims met or beat.
          </dd>
        </div>
        <div>
          <dt>Crash recovery</dt>
          <dd>
            Time from sending the crash command to the first reclaim of an
            interrupted job.
          </dd>
        </div>
        <div>
          <dt>Job accounting</dt>
          <dd>
            Each run reports failures, unfinished jobs, and duplicate result
            commits.
          </dd>
        </div>
      </dl>
      <BenchmarkExperiments />
    </section>
  );
}
