"use client";

import { useEffect, useState } from "react";
import { api, type Report } from "./lab-api";
import style from "./reports.module.css";

const reportDate = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});

export function Reports({ baseline }: { baseline: Report[] }) {
  const [published, setPublished] = useState<Report[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api<Report[]>("/api/benchmarks", { signal: controller.signal })
      .then(setPublished)
      .catch((error: Error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, []);
  const reports = [
    ...(published ?? []),
    ...baseline.filter(
      ({ id }) => !published?.some((report) => report.id === id),
    ),
  ];
  if (error && reports.length === 0)
    return (
      <p role="status" className={style.empty}>
        {error}
      </p>
    );
  if (published === null && reports.length === 0)
    return (
      <p role="status" className={style.empty}>
        Loading benchmark reports…
      </p>
    );
  if (!reports.length)
    return (
      <p className={style.empty}>
        Measured benchmark reports will appear here after a run is published.
      </p>
    );
  return (
    <div className={style.reports}>
      {reports.map((report) => (
        <article className={style.report} key={report.id}>
          <div className={style.title}>
            <h2>
              {report.recoveryMs === null
                ? "Throughput and queue latency"
                : "Worker crash recovery"}
            </h2>
            <time dateTime={report.measuredAt}>
              {reportDate.format(new Date(report.measuredAt))}
            </time>
          </div>
          <p>
            {report.kind} · {report.intensity} input · {report.workers} workers
            · {report.durationSeconds.toFixed(2)} s elapsed
          </p>
          <p>
            {report.machine} · Build{" "}
            <code title={report.commit}>{report.commit.slice(0, 12)}</code>
          </p>
          <dl>
            {[
              ["Throughput", `${report.throughput.toFixed(1)} jobs/s`],
              ["Jobs completed", `${report.completed} / ${report.submitted}`],
              ["Queue-to-claim p50", `${report.p50Ms.toFixed(2)} ms`],
              ["Queue-to-claim p95", `${report.p95Ms.toFixed(2)} ms`],
              ["Queue-to-claim p99", `${report.p99Ms.toFixed(2)} ms`],
              [
                "Crash recovery",
                report.recoveryMs === null
                  ? "—"
                  : `${report.recoveryMs.toFixed(2)} ms`,
              ],
              ["Failures", report.failed],
              ["Unfinished", report.lost],
              ["Duplicate commits", report.duplicateCommits],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </article>
      ))}
    </div>
  );
}
