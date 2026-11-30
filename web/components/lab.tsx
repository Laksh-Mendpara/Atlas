"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  api,
  ensureSession,
  post,
  workloadTypes,
  type LabEvent,
  type Session,
  type Snapshot,
  type Worker,
} from "./lab-api";
import style from "./lab.module.css";
import { AtlasFallback } from "./atlas-fallback";

type Frame = {
  snapshot: Snapshot;
  events: LabEvent[];
  cursor: number;
  reset: boolean;
};
type Sample = { queued: number; completed: number; at: number };

function useLab(id: string | null) {
  const [state, setState] = useState<Snapshot | null>(null);
  const [events, setEvents] = useState<LabEvent[]>([]);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [connection, setConnection] = useState<
    "Connecting" | "Live" | "Reconnecting" | "Unavailable"
  >("Connecting");
  useEffect(() => {
    if (!id) return;
    let disposed = false;
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout>;
    let handshake: ReturnType<typeof setTimeout>;
    let cursor = 0;
    let activeRun = "";
    let delay = 750;
    const path = `/api/experiments/${id}`;
    const controller = new AbortController();
    function record(snapshot: Snapshot) {
      setState(snapshot);
      const run = snapshot.runId || "";
      const changed = run !== activeRun;
      activeRun = run;
      const sample = {
        queued: snapshot.queued,
        completed: snapshot.completed,
        at: Date.now(),
      };
      setSamples((previous) =>
        changed ? [sample] : [...previous.slice(-79), sample],
      );
    }
    async function recent() {
      const feed = await api<{ events: LabEvent[] }>(`${path}/events`, {
        signal: controller.signal,
      });
      if (!disposed)
        setEvents((previous) => mergeEvents(feed.events, previous));
    }
    async function connect(initial: boolean) {
      if (disposed) return;
      try {
        const snapshot = await api<Snapshot>(path, {
          signal: controller.signal,
        });
        if (disposed) return;
        record(snapshot);
        if (initial) {
          cursor = snapshot.cursor;
          void recent().catch(() => undefined);
        }
        const scheme = location.protocol === "https:" ? "wss" : "ws";
        socket = new WebSocket(
          `${scheme}://${location.host}/ws/experiments/${id}?after=${cursor}`,
        );
        handshake = setTimeout(() => socket?.close(), 6000);
        socket.onopen = () => {
          clearTimeout(handshake);
          delay = 750;
          setConnection("Live");
        };
        socket.onmessage = (message) => {
          const frame = JSON.parse(message.data) as Frame;
          cursor = frame.cursor;
          record(frame.snapshot);
          if (frame.reset) {
            setEvents([]);
            void recent().catch(() => undefined);
          } else if (frame.events.length) {
            setEvents((previous) => mergeEvents(previous, frame.events));
          }
        };
        socket.onclose = () => {
          clearTimeout(handshake);
          if (!disposed) schedule(false);
        };
        socket.onerror = () => socket?.close();
      } catch {
        if (disposed) return;
        setConnection("Unavailable");
        retry = setTimeout(() => void connect(initial), 5000);
      }
    }
    function schedule(initial: boolean) {
      setConnection("Reconnecting");
      retry = setTimeout(() => void connect(initial), delay);
      delay = Math.min(delay * 2, 10000);
    }
    setState(null);
    setEvents([]);
    setSamples([]);
    setConnection("Connecting");
    void connect(true);
    return () => {
      disposed = true;
      controller.abort();
      clearTimeout(retry);
      clearTimeout(handshake);
      socket?.close();
    };
  }, [id]);
  return { state, events, samples, connection };
}

function mergeEvents(previous: LabEvent[], incoming: LabEvent[]) {
  const unique = new Map(
    [...previous, ...incoming].map((event) => [event.cursor, event]),
  );
  return [...unique.values()]
    .sort((left, right) => left.cursor - right.cursor)
    .slice(-2000);
}

export function Lab({ initialId: id }: { initialId: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const [workload, setWorkload] = useState("graph");
  const [intensity, setIntensity] = useState("medium");
  const [count, setCount] = useState(100);
  const [paced, setPaced] = useState(true);
  const [pending, setPending] = useState("");
  const [message, setMessage] = useState("");
  const [submittedRun, setSubmittedRun] = useState("");
  const [requestedCrash, setRequestedCrash] = useState<{
    runId: string;
    id: string;
    previousCount: number;
  } | null>(null);
  const [allEvents, setAllEvents] = useState(false);
  const keys = useRef(new Map<string, string>());
  const { state, events, samples, connection } = useLab(id);
  const offline = connection === "Unavailable";
  const hasSnapshot = state !== null;
  const shared = id === "shared";
  const running = Boolean(state && (state.queued > 0 || state.running > 0));
  const runDone = Boolean(state?.submitted && !running);
  const remaining = running ? 500 - (state?.submitted ?? 0) : 500;
  const canSubmit = Boolean(
    session && state && !offline && !pending && !state.poolOccupied,
  );
  const trackedRun = submittedRun || state?.runId;
  const inspector = `/atlas/experiment/${id}/inspect`;
  const runQuery = state?.runId ? `run=${state.runId}&` : "";
  const jobQuery = trackedRun ? `run=${trackedRun}&` : "";
  const awaitingCrash = Boolean(
    requestedCrash &&
      state &&
      requestedCrash.runId === state.runId &&
      requestedCrash.id !== state.crashId &&
      state.crashCount <= requestedCrash.previousCount,
  );
  const crashState = awaitingCrash ? "waiting" : state?.crashStatus;
  const visible = useMemo(
    () =>
      events
        .filter((event) => event.runId === state?.runId)
        .filter(
          (event) =>
            allEvents ||
            (event.kind !== "JOB_ASSIGNED" && event.kind !== "JOB_COMPLETED"),
        )
        .slice(-100)
        .reverse(),
    [events, allEvents, state?.runId],
  );

  useEffect(() => {
    if (!hasSnapshot || offline || session) return;
    let active = true;
    let retry: ReturnType<typeof setTimeout>;
    function initialize() {
      void ensureSession()
        .then((ready) => {
          if (active) setSession(ready);
        })
        .catch(() => {
          if (active) retry = setTimeout(initialize, 5000);
        });
    }
    initialize();
    if (new URLSearchParams(location.search).get("auth") === "failed") {
      setMessage(
        "GitHub sign-in could not finish. Your guest session is still available.",
      );
    }
    return () => {
      active = false;
      clearTimeout(retry);
    };
  }, [hasSnapshot, offline, session]);

  async function action(label: string, perform: () => Promise<void>) {
    setPending(label);
    setMessage("");
    try {
      setSession(await ensureSession());
      await perform();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setPending("");
    }
  }

  async function mutation<T>(path: string, payload: unknown) {
    const fingerprint = path + JSON.stringify(payload);
    const key =
      keys.current.get(fingerprint) ??
      Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
    keys.current.set(fingerprint, key);
    const result = await post<T>(path, payload, key);
    keys.current.delete(fingerprint);
    return result;
  }

  function submit() {
    void action("submit", async () => {
      const result = await mutation<{ runId: string }>(
        `/api/experiments/${id}/jobs`,
        { kind: workload, count, intensity, paced },
      );
      setSubmittedRun(result.runId);
      setMessage(
        "Jobs submitted. Watch worker pods scale, then crash a worker to follow the affected jobs.",
      );
    });
  }

  function crash() {
    if (!state?.runId) return;
    const { runId, crashCount } = state;
    void action("crash", async () => {
      const result = await mutation<{ id: string }>(
        `/api/experiments/${id}/chaos/crash`,
        { runId },
      );
      setRequestedCrash({ runId, id: result.id, previousCount: crashCount });
      setMessage(
        "Crash requested. Watch the recovery steps and activity feed below.",
      );
    });
  }

  function newExperiment() {
    void action("personal", async () => {
      const created = await post<{ id: string }>("/api/experiments", {});
      location.assign(`/atlas/experiment/${created.id}`);
    });
  }

  const heading = (
    <section className={style.heading}>
      <div>
        <p className="eyebrow">
          <span className="small-rule" /> ATLAS
        </p>
        <h1>{shared ? "Shared worker lab" : "Personal experiment"}</h1>
        <p>
          {shared
            ? "Submit a batch of computing tasks to the shared worker pool. Everyone can see this queue, its job results, and its recovery events."
            : "Only your session can see these jobs, results, and logs. Personal experiments use a separate worker pool with one run at a time."}
        </p>
      </div>
      <div className={style.mode}>
        {shared ? (
          <button
            className="button secondary"
            disabled={!session || offline || Boolean(pending)}
            onClick={newExperiment}
          >
            Open personal lab
          </button>
        ) : (
          <Link className="button secondary" href="/atlas">
            Back to shared lab
          </Link>
        )}
        {session && <small>{session.user.name}</small>}
        {session?.github && !session.user.name.startsWith("@") && (
          <a href="/api/auth/github">Sign in with GitHub</a>
        )}
        {session?.user.name.startsWith("@") && (
          <button
            className={style.textButton}
            onClick={() =>
              void action("logout", async () => {
                await post("/api/auth/logout", {});
                location.reload();
              })
            }
          >
            Sign out
          </button>
        )}
      </div>
    </section>
  );
  const offlineNotice = (
    <AtlasFallback
      message="The live scheduler is temporarily offline. We’ll keep checking for it."
      stale={hasSnapshot}
    />
  );

  if (!hasSnapshot) {
    return (
      <div className={`frame ${style.lab}`}>
        {heading}
        {offline ? (
          offlineNotice
        ) : (
          <p className={style.notice} role="status">
            Checking the live scheduler…{" "}
            <Link href="/atlas/demo">Watch the recording</Link>
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={`frame ${style.lab}`}>
      {heading}
      {offline && offlineNotice}
      {connection === "Reconnecting" && (
        <p className={style.notice} role="status">
          Live events are reconnecting. Job counts refresh while we retry.{" "}
          <Link href="/atlas/demo">Watch the recording</Link>
        </p>
      )}
      <nav className={style.workflowNav} aria-label="Lab tools">
        <a className="button secondary" href="#submit-jobs">
          Submit jobs
        </a>
        <a className="button secondary" href="#worker-recovery">
          Worker recovery
        </a>
        <Link
          className="button secondary"
          href={`${inspector}?${runQuery}view=recovery`}
        >
          Job assignments
        </Link>
        <Link
          className="button secondary"
          href={`${inspector}?${jobQuery}view=jobs${submittedRun ? "&mine=1" : ""}`}
        >
          {submittedRun && submittedRun !== state?.runId
            ? "My last job results"
            : "Jobs & results"}
        </Link>
        <Link
          className="button secondary"
          href={`${inspector}?${runQuery}view=logs`}
        >
          Events &amp; logs
        </Link>
      </nav>

      {(message || state?.poolOccupied) && (
        <p role="status" className={style.notice}>
          {message ||
            "Another personal experiment is using this pool. The submit buttons will become available when it finishes."}
        </p>
      )}

      <section className={style.metrics} aria-label="Run and pool summary">
        <Metric label="Jobs waiting" value={state?.queued} tone="accent" />
        <Metric label="Jobs executing" value={state?.running} tone="blue" />
        <Metric label="Jobs completed" value={state?.completed} />
        <Metric
          label="Jobs finished per second"
          value={state?.throughput.toFixed(1)}
        />
        <Metric
          label="Worker pods ready"
          value={
            state?.scale.available
              ? `${state.scale.ready} of ${state.scale.desired}`
              : undefined
          }
        />
      </section>

      <div className={style.grid}>
        <div className={style.left}>
          <section className={style.panel} id="submit-jobs">
            <div className={style.panelTitle}>
              <h2>Submit a workload</h2>
            </div>
            <form
              className={style.form}
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                submit();
              }}
            >
              <div className={style.fields}>
                <label>
                  Task
                  <select
                    aria-label="Task"
                    value={workload}
                    onChange={(event) => setWorkload(event.target.value)}
                  >
                    {workloadTypes.map(([kind, name]) => (
                      <option key={kind} value={kind}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Jobs
                  <input
                    type="number"
                    min="1"
                    max={Math.max(1, remaining)}
                    value={count || ""}
                    onChange={(event) => setCount(Number(event.target.value))}
                    required
                  />
                </label>
                <label>
                  Input size
                  <select
                    aria-label="Input size"
                    value={intensity}
                    onChange={(event) => setIntensity(event.target.value)}
                  >
                    <option value="low">Small</option>
                    <option value="medium">Medium</option>
                    <option value="high">Large</option>
                  </select>
                </label>
              </div>
              <label className={style.pacing}>
                <input
                  type="checkbox"
                  checked={paced}
                  onChange={(event) => setPaced(event.target.checked)}
                />
                Pace jobs for the recovery demo
              </label>
              <p className={style.hint}>
                {workloadTypes.find(([kind]) => kind === workload)?.[2]}
                {paced &&
                  ` Each attempt takes at least ${workload === "graph" ? 5 : 2} seconds, giving the pool time to scale and you time to try a crash.`}
              </p>
              <button
                className="button primary"
                type="submit"
                disabled={
                  !canSubmit || count > remaining || (running && !shared)
                }
              >
                {pending === "submit" ? "Submitting…" : "Submit workload"}
              </button>
              {running && remaining <= 0 && (
                <p className={style.hint}>
                  This run reached its 500-job limit. Submit again when it
                  finishes.
                </p>
              )}
            </form>
          </section>

          <section className={style.panel} id="worker-recovery">
            <div className={style.panelTitle}>
              <h2>Worker recovery</h2>
              <span>
                <i
                  className={`status-dot ${connection === "Live" ? "accent" : ""}`}
                />
                {connection}
              </span>
            </div>
            <p className={style.explainer}>
              A ready pod can take work. Kubernetes sets how many pods should be
              ready across this pool. Each pod has four job slots, which can be
              empty even while the pod is ready.
            </p>
            <div className={style.demo}>
              <p>
                The scheduler sends the crash command to the next worker that
                confirms it is executing a job. Kubernetes restarts the pod’s
                container. The scheduler returns unfinished jobs to the queue
                when their leases expire.
              </p>
              <button
                className="button danger"
                disabled={
                  !session ||
                  offline ||
                  !running ||
                  Boolean(pending) ||
                  awaitingCrash ||
                  state?.crashPending ||
                  (state != null && state.crashCount >= state.crashLimit)
                }
                onClick={crash}
              >
                {pending === "crash" ? "Requesting crash…" : "Crash a worker"}
              </button>
              {state?.runId && (
                <p className={style.hint}>
                  {state.crashCount} of {state.crashLimit} crash requests used.{" "}
                  <Link href={`${inspector}?${runQuery}view=recovery`}>
                    Follow affected jobs
                  </Link>
                </p>
              )}
              {!running && !crashState && (
                <p className={style.hint}>
                  Submit a paced workload to try a crash.
                </p>
              )}
              {crashState && (
                <p role="status" className={style.crashStatus}>
                  {crashState === "waiting" &&
                    "Crash requested. Waiting for a worker with a live job lease."}
                  {crashState === "sent" &&
                    (!state?.crashPending
                      ? "Crash sent. No reassignment has been recorded for this request."
                      : "Crash sent. Waiting for an interrupted job to be reclaimed.")}
                  {crashState === "expired" &&
                    "The crash request expired before a worker confirmed a live lease."}
                  {crashState === "recovered" &&
                    `Recovered. The first interrupted job was claimed again after ${((state?.recoveryMs ?? 0) / 1000).toFixed(2)} s.`}
                </p>
              )}
            </div>
            <WorkerTable workers={state?.workers ?? []} />
          </section>

          <section className={style.panel}>
            <div className={style.panelTitle}>
              <h2>Queue over time</h2>
              <span>Since this page opened</span>
            </div>
            <QueueChart samples={samples} />
          </section>
        </div>

        <div className={style.right}>
          {runDone && state && (
            <section
              className={`${style.panel} ${style.result}`}
              aria-label="Run outcome"
            >
              <div className={style.panelTitle}>
                <h2>
                  {state.failed ? "Run finished with failures" : "Run complete"}
                </h2>
              </div>
              <dl>
                <div>
                  <dt>Jobs completed</dt>
                  <dd>
                    {state.completed} of {state.submitted}
                  </dd>
                </div>
                <div>
                  <dt>Failed jobs</dt>
                  <dd>{state.failed}</dd>
                </div>
                <div>
                  <dt>Duplicate results committed</dt>
                  <dd>{state.duplicateCommits}</dd>
                </div>
              </dl>
              <Link
                className="button primary"
                href={`${inspector}?run=${state.runId}&view=jobs${submittedRun === state.runId ? "&mine=1" : ""}`}
              >
                See task inputs and results
              </Link>
            </section>
          )}
          <section className={style.panel} id="activity">
            <div className={style.panelTitle}>
              <h2>Live activity</h2>
              <button
                className={style.textButton}
                type="button"
                aria-pressed={allEvents}
                onClick={() => setAllEvents(!allEvents)}
              >
                {allEvents ? "Show key events" : "Include all jobs"}
              </button>
            </div>
            <div
              className={style.timeline}
              tabIndex={0}
              role="region"
              aria-label="Timestamped activity"
            >
              {visible.length === 0 && (
                <p className={style.empty}>
                  Submission, worker scaling, and recovery events appear here.
                </p>
              )}
              {visible.map((entry) => (
                <div
                  className={style.event}
                  key={entry.cursor}
                  data-recovery={/CRASH|LEASE_EXPIRED|JOB_RECLAIMED|CONTAINER_RESTARTED/.test(
                    entry.kind,
                  )}
                >
                  <time dateTime={entry.at}>
                    {new Date(entry.at).toLocaleTimeString([], {
                      hour12: false,
                    })}
                  </time>
                  <div>
                    <strong>{entry.actor}</strong>
                    <p>{entry.message}</p>
                    {entry.traceId && (
                      <Link
                        href={`/atlas/experiment/${id}/trace/${entry.traceId}`}
                      >
                        View trace
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className={style.demo}>
              <Link
                className="button secondary"
                href={`${inspector}?${runQuery}view=events`}
              >
                Open complete activity &amp; logs
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  tone,
  unit,
}: {
  label: string;
  value?: number | string;
  tone?: string;
  unit?: string;
}) {
  return (
    <div className={style.metric}>
      <span>{label}</span>
      <strong data-tone={tone}>
        {value ?? "—"}
        {unit && value != null && <small>{unit}</small>}
      </strong>
    </div>
  );
}

function workerLabel(worker: Worker) {
  return `${worker.podName.split("-").at(-1)} · ${worker.id.slice(0, 6)}`;
}

function WorkerTable({ workers }: { workers: Worker[] }) {
  if (!workers.length)
    return (
      <p className={style.empty}>
        Worker details appear when this experiment is connected.
      </p>
    );
  return (
    <div
      className={style.tableWrap}
      tabIndex={0}
      role="region"
      aria-label="Worker status table"
    >
      <table className={style.table}>
        <thead>
          <tr>
            <th>Worker</th>
            <th>State</th>
            <th>Job slots in use</th>
            <th>Heartbeat</th>
          </tr>
        </thead>
        <tbody>
          {workers.map((worker) => (
            <tr key={worker.id}>
              <td title={worker.podName}>{workerLabel(worker)}</td>
              <td>
                <span className={style.workerState} data-state={worker.state}>
                  {(
                    {
                      READY: "Ready",
                      BUSY: "At capacity",
                      DRAINING: "Draining",
                      DEAD: "Offline",
                    } as Record<string, string>
                  )[worker.state] ?? worker.state}
                </span>
              </td>
              <td>
                {worker.active} of {worker.capacity}
              </td>
              <td>
                {new Date(worker.heartbeatAt).toLocaleTimeString([], {
                  hour12: false,
                })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function QueueChart({ samples }: { samples: Sample[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    const draw = () => {
      const bounds = target.getBoundingClientRect();
      const scale = window.devicePixelRatio || 1;
      if (bounds.width <= 0) return;
      target.width = bounds.width * scale;
      target.height = bounds.height * scale;
      const context = target.getContext("2d");
      if (!context) return;
      context.scale(scale, scale);
      const width = bounds.width;
      const height = bounds.height;
      const max = Math.max(
        1,
        ...samples.map((sample) => Math.max(sample.queued, sample.completed)),
      );
      const left = 29,
        right = width - 9,
        top = 12,
        bottom = height - 23;
      context.font = "10px monospace";
      for (let row = 0; row < 5; row++) {
        const y = top + ((bottom - top) * row) / 4;
        context.strokeStyle = "#33434b";
        context.beginPath();
        context.moveTo(left, y);
        context.lineTo(right, y);
        context.stroke();
        context.fillStyle = "#a8b7b9";
        context.fillText(String(Math.round((max * (4 - row)) / 4)), 1, y + 3);
      }
      const field = (key: "queued" | "completed", color: string) => {
        context.beginPath();
        context.strokeStyle = color;
        context.lineWidth = 2;
        samples.forEach((sample, index) => {
          const period = Math.max(1000, samples.at(-1)!.at - samples[0].at);
          const x =
            left + ((right - left) * (sample.at - samples[0].at)) / period;
          const y = bottom - ((bottom - top) * sample[key]) / max;
          if (index === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.stroke();
      };
      if (samples.length) {
        field("queued", "#a2f6d2");
        field("completed", "#a7bef9");
        context.fillStyle = "#a8b7b9";
        context.fillText(
          new Date(samples[0].at).toLocaleTimeString([], { hour12: false }),
          left,
          height - 6,
        );
        context.textAlign = "right";
        context.fillText("now", right, height - 6);
      }
    };
    const observer = new ResizeObserver(draw);
    observer.observe(target);
    draw();
    return () => observer.disconnect();
  }, [samples]);
  const last = samples.at(-1);
  return (
    <div className={style.chart}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={
          last
            ? `Queue history. ${last.queued} queued and ${last.completed} completed.`
            : "Queue history, awaiting job data."
        }
      />
      <div className={style.legend}>
        <span>Queued</span>
        <span>Completed</span>
      </div>
    </div>
  );
}
