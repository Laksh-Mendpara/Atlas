"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  api,
  workloadTypes,
  type JobResult,
  type LabEvent,
  type Snapshot,
} from "./lab-api";
import styles from "./observability.module.css";

type Observation = {
  at: string;
  event: string;
  service: string;
  runId: string;
  traceId?: string;
  jobId?: string;
  attempt?: number;
};

type RunDetails = {
  snapshot: Snapshot;
  recentRuns: { id: string; at: string; submitted: number }[];
  events: LabEvent[];
  timing: {
    attempts: number;
    retriedJobs: number;
    expiredLeases: number;
    tracedJobs: number;
    p50Ms: number | null;
    p95Ms: number | null;
    p99Ms: number | null;
  };
  logs: Observation[] | null;
  logsAvailable: boolean;
};

type Span = {
  name: string;
  id: string;
  parentId?: string;
  service: string;
  jobId?: string;
  attempt?: number;
  error?: boolean;
  offsetMs: number;
  durationMs: number;
};

type TraceDetails = {
  spans: Span[];
  traceAvailable: boolean;
  events: LabEvent[];
  logs: Observation[] | null;
  logsAvailable: boolean;
  job: JobResult | null;
};

const refreshInterval = 12000;

const spanNames: Record<string, string> = {
  "POST /api/experiments/{id}/jobs": "API accepts submission",
  "postgres.submit_jobs": "Queue writes in PostgreSQL",
  "scheduler.claim": "Scheduler claims job",
  "scheduler.lease_expired": "Scheduler expires lease",
  "worker.execute": "Worker executes attempt",
  "POST /internal/jobs/{id}/complete": "API receives completion",
  "postgres.commit_result": "PostgreSQL checks and commits result",
};

type RecordRow = {
  key: string;
  at: string;
  source: string;
  event: string;
  detail: string;
  job?: string;
  traceId?: string;
};

const actionNames: Record<string, string> = {
  batch_queued: "Batch committed",
  lease_claimed: "Lease claimed",
  lease_expired: "Lease expired",
  execution_started: "Execution started",
  execution_finished: "Executor returned",
  worker_crash_requested: "Worker crash requested",
  worker_crash: "Worker crash received",
  worker_slowdown: "Worker slowdown applied",
};

function readable(value: string) {
  const phrase = value.replaceAll("_", " ").toLowerCase();
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

function auditRows(events: LabEvent[]): RecordRow[] {
  return events
    .map((item) => ({
      key: String(item.cursor),
      at: item.at,
      source: item.actor,
      event: readable(item.kind),
      detail: item.message,
      job: item.resource,
      traceId: item.traceId,
    }))
    .reverse();
}

function runtimeRows(logs: Observation[]): RecordRow[] {
  return logs.map((item, index) => ({
    key: `${item.at}-${item.event}-${index}`,
    at: item.at,
    source: item.service,
    event: actionNames[item.event] ?? readable(item.event),
    detail: item.attempt ? `Attempt ${item.attempt}` : "",
    job: item.jobId,
    traceId: item.traceId,
  }));
}

function timestamp(value: string) {
  return new Date(value).toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    fractionalSecondDigits: 3,
  });
}

function milliseconds(value: number | null | undefined) {
  return value == null
    ? "—"
    : `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} ms`;
}

function tracePage(experiment: string, trace: string) {
  return `/atlas/experiment/${experiment}/trace/${trace}`;
}

function RowConsole({
  title,
  description,
  rows,
  experiment,
  currentTrace,
}: {
  title: string;
  description?: string;
  rows: RecordRow[];
  experiment: string;
  currentTrace?: string;
}) {
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const query = filter.trim().toLowerCase();
  const matching = rows.filter((row) =>
    [row.at, row.source, row.event, row.detail, row.job, row.traceId]
      .join(" ")
      .toLowerCase()
      .includes(query),
  );
  const maxPage = Math.max(0, Math.ceil(matching.length / 40) - 1);
  const index = Math.min(page, maxPage);
  return (
    <section className={styles.console}>
      <h2>{title}</h2>
      {description && <p className={styles.intro}>{description}</p>}
      <div className={styles.toolbar}>
        <label>
          Filter records{" "}
          <input
            className={styles.search}
            type="search"
            value={filter}
            placeholder="Event, worker, job, trace…"
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(0);
            }}
          />
        </label>
        <span>
          {matching.length} {matching.length === 1 ? "record" : "records"}
        </span>
      </div>
      {matching.length ? (
        <div
          className={styles.tableScroll}
          tabIndex={0}
          role="region"
          aria-label={title}
        >
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Source</th>
                <th scope="col">Event</th>
                <th scope="col">Detail</th>
                <th scope="col">Trace</th>
              </tr>
            </thead>
            <tbody>
              {matching.slice(index * 40, index * 40 + 40).map((row) => (
                <tr key={row.key}>
                  <td className={styles.code}>
                    <time dateTime={row.at}>{timestamp(row.at)}</time>
                  </td>
                  <td>{row.source}</td>
                  <td>{row.event}</td>
                  <td>
                    {row.detail}
                    {row.job && (
                      <>
                        {" "}
                        <code title={row.job}>{row.job.slice(0, 12)}</code>
                      </>
                    )}
                  </td>
                  <td>
                    {row.traceId && row.traceId !== currentTrace ? (
                      <Link
                        className={styles.link}
                        href={tracePage(experiment, row.traceId)}
                        title={row.traceId}
                      >
                        Open trace
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={styles.empty}>
          {rows.length
            ? "No records match the filter."
            : "There are no records for this view yet."}
        </p>
      )}
      {maxPage > 0 && (
        <div className={styles.pager}>
          <button
            className="button secondary"
            disabled={index === 0}
            onClick={() => setPage(index - 1)}
          >
            Previous
          </button>
          <span>
            Page {index + 1} of {maxPage + 1}
          </span>
          <button
            className="button secondary"
            disabled={index === maxPage}
            onClick={() => setPage(index + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}

function useInspect<T>(path: string, refreshEvery?: number) {
  const [response, setResponse] = useState<{ path: string; value: T } | null>(
    null,
  );
  const [problem, setProblem] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const load = () =>
      api<T>(path, { signal: controller.signal })
        .then((value) => {
          setResponse({ path, value });
          setProblem("");
        })
        .catch((error: Error) => {
          if (!controller.signal.aborted) setProblem(error.message);
        });
    void load();
    const timer = refreshEvery && setInterval(load, refreshEvery);
    return () => {
      controller.abort();
      if (timer) clearInterval(timer);
    };
  }, [path, refreshEvery, revision]);
  return {
    data: response?.path === path ? response.value : null,
    previous: response?.value,
    problem,
    refresh: () => setRevision((value) => value + 1),
  };
}

function RunStats({ values }: { values: [string, ReactNode][] }) {
  return (
    <dl className={styles.runStats}>
      {values.map(([label, value]) => (
        <div className={styles.runStat} key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function AssignmentPath({ job }: { job: JobResult }) {
  if (!job.assignments.length) {
    return <p className={styles.intro}>Waiting for the first worker claim.</p>;
  }
  return (
    <ol className={styles.assignmentPath} aria-label="Job assignment history">
      {job.assignments.map((attempt) => (
        <li
          key={attempt.attempt}
          data-interrupted={attempt.status === "expired"}
        >
          <strong>
            Attempt {attempt.attempt} ·{" "}
            {attempt.crashId && attempt.status === "expired"
              ? "Worker crash · lease expired"
              : attempt.status === "completed"
                ? "Result committed"
                : attempt.status === "running"
                  ? attempt.crashId
                    ? "Crash sent · lease still active"
                    : "Executing"
                  : attempt.status === "expired"
                    ? "Lease expired"
                    : "Execution failed"}
          </strong>
          <code title={attempt.workerId}>
            {attempt.pod} · {attempt.workerId.slice(0, 8)}
          </code>
          <span>
            Claimed{" "}
            <time dateTime={attempt.startedAt}>
              {timestamp(attempt.startedAt)}
            </time>
          </span>
          {attempt.crashAt && (
            <span>
              Crash command sent{" "}
              <time dateTime={attempt.crashAt}>
                {timestamp(attempt.crashAt)}
              </time>
            </span>
          )}
          {attempt.finishedAt && (
            <span>
              {attempt.status === "expired" ? "Lease expired" : "Finished"}{" "}
              <time dateTime={attempt.finishedAt}>
                {timestamp(attempt.finishedAt)}
              </time>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function WorkerAssignments({
  jobs,
  selected,
  onSelect,
}: {
  jobs: JobResult[];
  selected: string;
  onSelect: (worker: string) => void;
}) {
  const workers = new Map<
    string,
    {
      pod: string;
      total: number;
      running: number;
      interrupted: number;
      crashed: boolean;
    }
  >();
  for (const job of jobs) {
    for (const attempt of job.assignments) {
      const worker = workers.get(attempt.workerId) ?? {
        pod: attempt.pod,
        total: 0,
        running: 0,
        interrupted: 0,
        crashed: false,
      };
      worker.total++;
      if (attempt.status === "running") worker.running++;
      if (attempt.status === "expired" && attempt.crashId) worker.interrupted++;
      worker.crashed ||= Boolean(attempt.crashId);
      workers.set(attempt.workerId, worker);
    }
  }
  const lanes = Array.from(workers).sort(
    ([, left], [, right]) =>
      Number(right.crashed) - Number(left.crashed) ||
      right.running - left.running ||
      right.total - left.total,
  );
  const most = Math.max(1, ...lanes.map(([, worker]) => worker.total));
  if (!lanes.length) return null;
  return (
    <div className={styles.workerAssignments}>
      <h3>Attempts by worker</h3>
      <p className={styles.intro}>
        Select a worker process to find every job it claimed. A restarted
        container has a new worker ID.
      </p>
      <div className={styles.workerLanes} aria-label="Filter by worker">
        {lanes.map(([id, worker]) => (
          <button
            type="button"
            key={id}
            aria-pressed={selected === id}
            onClick={() => onSelect(selected === id ? "" : id)}
          >
            <code>
              {worker.pod} · {id.slice(0, 8)}
            </code>
            <span>
              {worker.total} attempts · {worker.running} executing
              {worker.crashed &&
                ` · crash sent · ${worker.interrupted} interrupted`}
            </span>
            <span className={styles.assignmentBar} aria-hidden="true">
              <i
                style={{
                  width: `${((worker.total - worker.interrupted) / most) * 100}%`,
                }}
              />
              <i
                data-crash
                style={{ width: `${(worker.interrupted / most) * 100}%` }}
              />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function JobResults({
  experiment,
  run,
  initialMine,
  recovery,
}: {
  experiment: string;
  run: string;
  initialMine: boolean;
  recovery: boolean;
}) {
  const { data, problem } = useInspect<{ jobs: JobResult[] }>(
    `/api/experiments/${experiment}/jobs?run=${run}`,
    5000,
  );
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("all");
  const [mine, setMine] = useState(initialMine);
  const [page, setPage] = useState(0);
  const [worker, setWorker] = useState("");
  const [crashOnly, setCrashOnly] = useState(false);
  const query = filter.trim().toLowerCase();
  const matching = (data?.jobs ?? [])
    .filter(
      (job) =>
        (!mine || job.mine) &&
        (status === "all" || job.status === status) &&
        (!worker ||
          job.assignments.some((attempt) => attempt.workerId === worker)) &&
        (!crashOnly || job.assignments.some((attempt) => attempt.crashId)) &&
        [job.id, job.kind, job.seed, job.result]
          .join(" ")
          .toLowerCase()
          .includes(query),
    )
    .sort((left, right) =>
      recovery
        ? Number(right.assignments.some((attempt) => attempt.crashId)) -
            Number(left.assignments.some((attempt) => attempt.crashId)) ||
          Number(right.attempts > 1) - Number(left.attempts > 1) ||
          Number(right.status === "running") - Number(left.status === "running")
        : 0,
    );
  const pageSize = 20;
  const lastPage = Math.max(0, Math.ceil(matching.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  return (
    <section className={styles.tracePanel}>
      <h2>
        {recovery ? "Job assignments and recovery" : "Job inputs and results"}
      </h2>
      <p className={styles.intro}>
        {recovery
          ? "Affected jobs appear first. Open a job to see who claimed it, when its lease expired, and where it ran next."
          : "Open a job to see its input, worker assignments, and the SHA-256 digest stored as its result."}
      </p>
      {recovery && data && (
        <WorkerAssignments
          jobs={data.jobs}
          selected={worker}
          onSelect={(id) => {
            setWorker(id);
            setPage(0);
          }}
        />
      )}
      <div className={styles.toolbar}>
        <label>
          Find a job{" "}
          <input
            className={styles.search}
            type="search"
            value={filter}
            placeholder="Task, job ID, seed, or result"
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(0);
            }}
          />
        </label>
        {recovery && (
          <label>
            <input
              type="checkbox"
              checked={crashOnly}
              onChange={(event) => {
                setCrashOnly(event.target.checked);
                setPage(0);
              }}
            />{" "}
            Affected by a crash
          </label>
        )}
        <label>
          Status{" "}
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(0);
            }}
          >
            <option value="all">All statuses</option>
            <option value="completed">Completed</option>
            <option value="running">Running</option>
            <option value="queued">Queued</option>
            <option value="failed">Failed</option>
          </select>
        </label>
        {experiment === "shared" && (
          <label>
            <input
              type="checkbox"
              checked={mine}
              onChange={(event) => {
                setMine(event.target.checked);
                setPage(0);
              }}
            />{" "}
            My jobs only
          </label>
        )}
        {data && (
          <span role="status">
            {matching.length} of {data.jobs.length} jobs
          </span>
        )}
      </div>
      {problem && (
        <p className={styles.notice} role="status">
          {problem}
        </p>
      )}
      {!problem && !data && (
        <p className={styles.empty} role="status">
          Loading task inputs and results…
        </p>
      )}
      {data && matching.length === 0 && (
        <p className={styles.empty}>
          No jobs match those filters.
          {mine && " Clear My jobs only to see the entire shared batch."}
        </p>
      )}
      <div className={styles.jobList}>
        {matching
          .slice(currentPage * pageSize, (currentPage + 1) * pageSize)
          .map((job) => {
            const task = workloadTypes.find(([kind]) => kind === job.kind);
            const crash = job.assignments.some((attempt) => attempt.crashId);
            return (
              <details className={styles.job} key={job.id}>
                <summary>
                  <strong>{task?.[1] ?? job.kind}</strong>
                  <code>{job.id.slice(0, 10)}</code>
                  <span data-status={job.status}>{readable(job.status)}</span>
                  {crash && (
                    <span className={styles.crashBadge}>Crash affected</span>
                  )}
                  {job.attempts > 1 && <span>{job.attempts} attempts</span>}
                  {experiment === "shared" && job.mine && <span>My job</span>}
                </summary>
                <div className={styles.jobDetails}>
                  <AssignmentPath job={job} />
                  <p>{task?.[2]}</p>
                  <dl>
                    <div>
                      <dt>Job ID</dt>
                      <dd>
                        <code>{job.id}</code>
                      </dd>
                    </div>
                    <div>
                      <dt>Input seed</dt>
                      <dd>
                        <code>{job.seed}</code>
                      </dd>
                    </div>
                    <div>
                      <dt>Input size</dt>
                      <dd>
                        {
                          { low: "Small", medium: "Medium", high: "Large" }[
                            job.intensity
                          ]
                        }
                        {job.paced ? " · paced for recovery demo" : ""}
                      </dd>
                    </div>
                    <div>
                      <dt>Attempts</dt>
                      <dd>{job.attempts}</dd>
                    </div>
                    <div>
                      <dt>Submitted</dt>
                      <dd>
                        <time dateTime={job.submittedAt}>
                          {timestamp(job.submittedAt)}
                        </time>
                      </dd>
                    </div>
                    {job.finishedAt && (
                      <div>
                        <dt>Finished</dt>
                        <dd>
                          <time dateTime={job.finishedAt}>
                            {timestamp(job.finishedAt)}
                          </time>
                        </dd>
                      </div>
                    )}
                    <div className={styles.jobResult}>
                      <dt>Committed result</dt>
                      <dd>
                        {job.result ? (
                          <code>{job.result}</code>
                        ) : job.status === "failed" ? (
                          "The job exhausted its attempts without committing a result."
                        ) : (
                          "The result will appear after the job completes."
                        )}
                      </dd>
                    </div>
                  </dl>
                  {job.traceId && (
                    <Link
                      className="button secondary"
                      href={tracePage(experiment, job.traceId)}
                    >
                      Open job trace
                    </Link>
                  )}
                </div>
              </details>
            );
          })}
      </div>
      {lastPage > 0 && (
        <div className={styles.pager}>
          <button
            className="button secondary"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous jobs
          </button>
          <span>
            Page {currentPage + 1} of {lastPage + 1}
          </span>
          <button
            className="button secondary"
            disabled={currentPage === lastPage}
            onClick={() => setPage(currentPage + 1)}
          >
            Next jobs
          </button>
        </div>
      )}
    </section>
  );
}

const views = {
  jobs: "Jobs & results",
  recovery: "Job assignments",
  events: "Events",
  logs: "Runtime logs",
  traces: "Traces",
} as const;
type View = keyof typeof views;

export function RunInspector({
  experiment,
  initialRun,
  initialView,
  initialMine,
}: {
  experiment: string;
  initialRun: string;
  initialView: string;
  initialMine: boolean;
}) {
  const [run, setRun] = useState(initialRun);
  const [view, setView] = useState<View>(
    Object.hasOwn(views, initialView) ? (initialView as View) : "jobs",
  );
  const path = `/api/experiments/${experiment}/inspect${run ? "?run=" + run : ""}`;
  const { data, previous, problem, refresh } = useInspect<RunDetails>(
    path,
    refreshInterval,
  );
  function navigate(nextRun: string, nextView: View) {
    setRun(nextRun);
    setView(nextView);
    const query = new URLSearchParams({ view: nextView });
    if (nextRun) query.set("run", nextRun);
    window.history.replaceState(null, "", "?" + query.toString());
  }
  const traceGroups = new Map<string, LabEvent[]>();
  for (const event of data?.events ?? []) {
    if (event.traceId) {
      const list = traceGroups.get(event.traceId) ?? [];
      list.push(event);
      traceGroups.set(event.traceId, list);
    }
  }

  return (
    <>
      <div className={styles.toolbar}>
        {!!(previous?.recentRuns.length || run) && (
          <label>
            Run{" "}
            <select
              value={run}
              onChange={(event) => navigate(event.target.value, view)}
            >
              <option value="">Latest run</option>
              {run && !previous?.recentRuns.some((item) => item.id === run) && (
                <option value={run}>Selected run · {run.slice(0, 8)}</option>
              )}
              {previous?.recentRuns.map((item) => (
                <option key={item.id} value={item.id}>
                  {new Date(item.at).toLocaleString()} · {item.submitted} jobs
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="button secondary" onClick={refresh}>
          Refresh run
        </button>
        {data?.snapshot.runId && (
          <code className={styles.runCode}>Run {data.snapshot.runId}</code>
        )}
      </div>
      {problem && (
        <p className={styles.notice} role="status">
          {problem}
        </p>
      )}
      {!problem && !data && (
        <p className={styles.empty} role="status">
          Loading run data…
        </p>
      )}
      {data && !data.snapshot.runId && (
        <p className={styles.empty}>
          Submit a workload to see the task inputs, results, and activity here.
        </p>
      )}
      {data?.snapshot.runId && (
        <>
          <RunStats
            values={[
              ["Submitted", data.snapshot.submitted],
              ["Queued", data.snapshot.queued],
              ["Running", data.snapshot.running],
              ["Completed", data.snapshot.completed],
              ["Failed", data.snapshot.failed],
            ]}
          />
          <details className={styles.timingDetails}>
            <summary>Run timing and recovery details</summary>
            <RunStats
              values={[
                ["Attempts", data.timing.attempts],
                ["Retries", data.timing.retriedJobs],
                ["Lease expirations", data.timing.expiredLeases],
                ["Traced jobs", data.timing.tracedJobs],
                ["First claim p50", milliseconds(data.timing.p50Ms)],
                ["First claim p95", milliseconds(data.timing.p95Ms)],
                ["First claim p99", milliseconds(data.timing.p99Ms)],
                [
                  "Crash → first reclaim",
                  milliseconds(data.snapshot.recoveryMs),
                ],
                ["Duplicate commits", data.snapshot.duplicateCommits],
                ["Unaccounted jobs", data.snapshot.unaccounted],
              ]}
            />
          </details>
          <div className={styles.tabs} role="group" aria-label="Run views">
            {(Object.keys(views) as View[]).map((option) => (
              <button
                type="button"
                aria-pressed={view === option}
                key={option}
                onClick={() => navigate(run, option)}
              >
                {views[option]}
              </button>
            ))}
          </div>
          {(view === "jobs" || view === "recovery") && (
            <JobResults
              key={`${data.snapshot.runId}-${view}`}
              experiment={experiment}
              run={data.snapshot.runId}
              initialMine={run === initialRun && initialMine}
              recovery={view === "recovery"}
            />
          )}
          {view === "events" && (
            <RowConsole
              key="events"
              title="Scheduler and Kubernetes events"
              rows={auditRows(data.events)}
              experiment={experiment}
            />
          )}
          {view === "logs" &&
            (data.logsAvailable ? (
              <RowConsole
                key="logs"
                title="Run logs from Loki"
                description="Run-level submissions, crashes, and lease expirations from Loki. Open a job trace for its execution logs."
                rows={runtimeRows(data.logs ?? [])}
                experiment={experiment}
              />
            ) : (
              <p className={styles.notice}>
                Loki logs are currently unavailable. Job and worker events
                remain visible in the Events view.
              </p>
            ))}
          {view === "traces" && (
            <section className={styles.tracePanel}>
              <h2>Recorded traces</h2>
              {traceGroups.size === 0 ? (
                <p className={styles.empty}>
                  Trace IDs will appear when work is submitted or a lease
                  expires.
                </p>
              ) : (
                <div
                  className={styles.tableScroll}
                  role="region"
                  aria-label="Recorded traces"
                  tabIndex={0}
                >
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th scope="col">First event</th>
                        <th scope="col">Trace ID</th>
                        <th scope="col">Events</th>
                        <th scope="col">Waterfall</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from(traceGroups)
                        .reverse()
                        .map(([id, events]) => (
                          <tr key={id}>
                            <td>{events[0].message}</td>
                            <td>
                              <code>{id}</code>
                            </td>
                            <td>{events.length}</td>
                            <td>
                              <Link
                                className={styles.link}
                                href={tracePage(experiment, id)}
                              >
                                Open
                              </Link>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}

export function TraceInspector({
  experiment,
  traceId,
}: {
  experiment: string;
  traceId: string;
}) {
  const { data, problem, refresh } = useInspect<TraceDetails>(
    `/api/experiments/${experiment}/traces/${traceId}`,
    refreshInterval,
  );
  const byId = new Map(data?.spans.map((span) => [span.id, span]));
  const end = Math.max(
    1,
    ...(data?.spans ?? []).map((span) => span.offsetMs + span.durationMs),
  );
  const runId = data?.events.find((event) => event.runId)?.runId;
  function depth(span: Span) {
    let parent = span.parentId;
    let level = 0;
    while (parent && byId.has(parent) && level < 5) {
      level++;
      parent = byId.get(parent)?.parentId;
    }
    return level;
  }
  return (
    <>
      <div className={styles.toolbar}>
        {runId && (
          <Link
            className="button secondary"
            href={`/atlas/experiment/${experiment}/inspect?run=${runId}&view=jobs`}
          >
            Back to jobs in this run
          </Link>
        )}
        <button className="button secondary" onClick={refresh}>
          Refresh trace
        </button>
      </div>
      {problem && (
        <p className={styles.notice} role="status">
          {problem}
        </p>
      )}
      {!problem && !data && (
        <p className={styles.empty}>Loading recorded spans and logs…</p>
      )}
      {data && (
        <>
          {data.job && (
            <section className={styles.tracePanel}>
              <h2>Job assignment history</h2>
              <p className={styles.intro}>
                <code className={styles.runCode}>{data.job.id}</code> ·{" "}
                {readable(data.job.status)}
              </p>
              <AssignmentPath job={data.job} />
            </section>
          )}
          <section className={styles.tracePanel}>
            <h2>Tempo waterfall</h2>
            {!data.traceAvailable || !data.spans.length ? (
              <p className={styles.notice}>
                Spans are still arriving or have expired from Tempo. The
                recorded events are shown below.
              </p>
            ) : (
              <>
                <p className={styles.intro}>
                  {data.spans.length} spans · {milliseconds(end)} from first
                  span start to last span end
                </p>
                {data.spans.map((span) => (
                  <div className={styles.span} key={span.id}>
                    <div className={styles.spanHeader}>
                      <strong style={{ paddingInlineStart: depth(span) * 13 }}>
                        {spanNames[span.name] ?? span.name}
                      </strong>
                      <span>
                        {span.service}
                        {span.attempt
                          ? ` · attempt ${span.attempt}`
                          : ""} · {milliseconds(span.durationMs)}
                        {span.error ? " · error" : ""}
                      </span>
                    </div>
                    <div
                      className={styles.spanTrack}
                      aria-label={`Starts ${milliseconds(span.offsetMs)} after trace start`}
                    >
                      <i
                        style={{
                          left: `${(span.offsetMs / end) * 100}%`,
                          width: `${(span.durationMs / end) * 100}%`,
                        }}
                        data-worker={span.service === "atlas-worker"}
                        data-error={Boolean(span.error)}
                      />
                    </div>
                    {span.jobId && (
                      <code className={styles.runCode}>Job {span.jobId}</code>
                    )}
                  </div>
                ))}
              </>
            )}
          </section>
          {data.logsAvailable && (
            <RowConsole
              title="Correlated Loki logs"
              description="Up to 200 records carrying this trace ID from the last 48 hours."
              rows={runtimeRows(data.logs ?? [])}
              experiment={experiment}
              currentTrace={traceId}
            />
          )}
          {!data.logsAvailable && (
            <p className={styles.notice}>
              Loki logs are currently unavailable.
            </p>
          )}
          <div className={styles.group}>
            <RowConsole
              title="Correlated job events"
              rows={auditRows(data.events)}
              experiment={experiment}
              currentTrace={traceId}
            />
          </div>
        </>
      )}
    </>
  );
}
