"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { AtlasFallback } from "./atlas-fallback";
import { api } from "./lab-api";
import styles from "./observability.module.css";

type PlotSeries = { metric: string; pool?: string; points: [number, number][] };
type History = {
  start: number;
  end: number;
  step: number;
  series: PlotSeries[];
};
type Chart = {
  title: string;
  metrics: string[];
  unit?: string;
  counts?: boolean;
};

const descriptions: Record<string, string> = {
  queued: "Queued",
  running: "Running",
  completed: "Completed",
  retries: "Retried jobs",
  expired: "Lease expirations",
  desired: "Desired",
  ready: "Pod ready",
  heartbeats: "Worker registered",
  pending: "Pending pods",
  restarts: "Restarts",
  cpu: "CPU",
  memory: "Memory",
  requests: "Requests",
  errors: "5xx errors",
  p50: "p50",
  p95: "p95",
  p99: "p99",
  dispatch: "p95",
  claim_rate: "Claims",
  completion_reports: "Completion reports",
  stale: "Stale results",
};

const groups: { name: string; charts: Chart[] }[] = [
  {
    name: "Job execution",
    charts: [
      {
        title: "Shared queue and progress",
        metrics: ["queued", "running", "completed"],
        counts: true,
      },
      {
        title: "Shared job recovery",
        metrics: ["retries", "expired"],
        counts: true,
      },
      {
        title: "Shared queue-to-claim latency",
        metrics: ["dispatch"],
        unit: "ms",
      },
      {
        title: "Worker operation rate",
        metrics: ["claim_rate", "completion_reports"],
        unit: "/s",
      },
      {
        title: "Stale results in five-minute windows",
        metrics: ["stale"],
        counts: true,
      },
    ],
  },
  {
    name: "Kubernetes",
    charts: [
      {
        title: "Desired replicas vs. ready capacity",
        metrics: ["desired", "ready", "heartbeats"],
        counts: true,
      },
      { title: "Pending worker pods", metrics: ["pending"], counts: true },
      {
        title: "Restarts on present worker pods",
        metrics: ["restarts"],
        counts: true,
      },
      { title: "Worker CPU usage", metrics: ["cpu"], unit: "cores" },
      { title: "Worker memory usage", metrics: ["memory"], unit: "MiB" },
    ],
  },
  {
    name: "Portfolio API",
    charts: [
      {
        title: "Request and error rates",
        metrics: ["requests", "errors"],
        unit: "/s",
      },
      {
        title: "HTTP latency percentiles",
        metrics: ["p50", "p95", "p99"],
        unit: "ms",
      },
    ],
  },
];

const palette = [
  "#a2f6d2",
  "#9dbafa",
  "#f5c67c",
  "#dc9cf7",
  "#ff9c9d",
  "#64cbd8",
];

function format(value: number | undefined, unit?: string) {
  if (value == null) return "—";
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}${unit === "/s" ? unit : unit ? " " + unit : ""}`;
}

function label(series: PlotSeries) {
  return `${descriptions[series.metric]}${series.pool ? " · " + series.pool : ""}`;
}

function ChartCard({ chart, data }: { chart: Chart; data: History }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const all = chart.metrics.flatMap((key) =>
    data.series
      .filter((entry) => entry.metric === key)
      .sort((a, b) => (a.pool ?? "").localeCompare(b.pool ?? "")),
  );
  const active = all.filter((item) => item.points.length > 0);

  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    function draw() {
      if (!target) return;
      const box = target.getBoundingClientRect();
      if (box.width <= 0) return;
      const ratio = window.devicePixelRatio || 1;
      target.width = box.width * ratio;
      target.height = box.height * ratio;
      const context = target.getContext("2d");
      if (!context) return;
      context.scale(ratio, ratio);
      const left = 44,
        right = box.width - 9,
        top = 12,
        bottom = box.height - 24;
      const rawMax = Math.max(
        0,
        ...active.flatMap((serie) => serie.points.map((point) => point[1])),
      );
      const max = chart.counts
        ? Math.max(3, Math.ceil(rawMax / 3) * 3)
        : Math.max(rawMax * 1.07, rawMax > 0 ? 0.001 : 1);
      const x = (time: number) =>
        left + ((time - data.start) / (data.end - data.start)) * (right - left);
      context.font = "11px monospace";
      for (let index = 0; index <= 3; index++) {
        const y = top + ((bottom - top) * index) / 3;
        context.beginPath();
        context.strokeStyle = "#33434b";
        context.moveTo(left, y);
        context.lineTo(right, y);
        context.stroke();
        context.fillStyle = "#a8b7b9";
        context.fillText(
          ((max * (3 - index)) / 3).toLocaleString(undefined, {
            maximumFractionDigits: 2,
          }),
          1,
          y + 4,
        );
      }
      all.forEach((series, index) => {
        context.beginPath();
        context.strokeStyle = palette[index % palette.length];
        context.lineWidth = 1.8;
        series.points.forEach(([time, value], pointIndex) => {
          const y = bottom - (value / max) * (bottom - top);
          if (
            !pointIndex ||
            time - series.points[pointIndex - 1][0] > data.step * 1.5
          )
            context.moveTo(x(time), y);
          else context.lineTo(x(time), y);
          if (series.points.length === 1) context.lineTo(x(time) + 2, y);
        });
        context.stroke();
      });
      context.fillStyle = "#a8b7b9";
      context.fillText(clock(data.start), left, box.height - 5);
      context.textAlign = "right";
      context.fillText(clock(data.end), right, box.height - 5);
      if (cursor !== null) {
        context.beginPath();
        context.strokeStyle = "#d7e3e0";
        context.lineWidth = 1;
        context.moveTo(x(cursor), top);
        context.lineTo(x(cursor), bottom);
        context.stroke();
      }
    }
    const observer = new ResizeObserver(draw);
    observer.observe(target);
    draw();
    return () => observer.disconnect();
  });

  function hover(event: PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const progress = Math.min(
      1,
      Math.max(
        0,
        (event.clientX - box.left - 44) / Math.max(1, box.width - 53),
      ),
    );
    setCursor(data.start + progress * (data.end - data.start));
  }

  function valueFor(series: PlotSeries) {
    if (cursor === null) return series.points.at(-1)?.[1];
    const candidate = series.points.reduce<[number, number] | undefined>(
      (best, point) =>
        !best || Math.abs(point[0] - cursor) < Math.abs(best[0] - cursor)
          ? point
          : best,
      undefined,
    );
    return candidate && Math.abs(candidate[0] - cursor) <= data.step
      ? candidate[1]
      : undefined;
  }

  return (
    <article className={styles.chart}>
      <h3>{chart.title}</h3>
      {active.length ? (
        <>
          <canvas
            ref={canvas}
            onPointerMove={hover}
            onPointerLeave={() => setCursor(null)}
            role="img"
            aria-label={`${chart.title} over time. Latest values are listed below.`}
          />
          <div className={styles.chartLegend}>
            {all.map((series, index) => (
              <div key={`${series.metric}-${series.pool}`}>
                <span
                  className={styles.seriesDot}
                  style={{ background: palette[index % palette.length] }}
                />
                <span>{label(series)}</span>
                <strong>{format(valueFor(series), chart.unit)}</strong>
              </div>
            ))}
          </div>
          <p className={styles.chartTime}>
            {cursor === null ? "Latest sample in range" : clock(cursor, true)}
          </p>
        </>
      ) : (
        <p className={styles.empty}>No samples in this time range.</p>
      )}
    </article>
  );
}

function clock(timestamp: number, seconds = false) {
  return new Date(timestamp * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
  });
}

export function RuntimeMetrics() {
  const [range, setRange] = useState("15m");
  const [data, setData] = useState<History | null>(null);
  const [problem, setProblem] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = () =>
      api<History>(`/api/observability/metrics?range=${range}`, {
        signal: controller.signal,
      })
        .then((result) => {
          setData(result);
          setProblem("");
        })
        .catch((error: Error) => {
          if (!controller.signal.aborted) setProblem(error.message);
        });
    void load();
    const timer = setInterval(load, 15000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [range, revision]);

  return (
    <>
      <div className={styles.toolbar}>
        <label>
          Time range{" "}
          <select
            value={range}
            onChange={(event) => {
              setData(null);
              setProblem("");
              setRange(event.target.value);
            }}
          >
            <option value="15m">Last 15 minutes</option>
            <option value="1h">Last hour</option>
            <option value="6h">Last 6 hours</option>
          </select>
        </label>
        <button
          className="button secondary"
          onClick={() => setRevision((value) => value + 1)}
        >
          Refresh
        </button>
        {data && (
          <span>
            Prometheus samples every {data.step}s in this view · updated{" "}
            {clock(data.end, true)}
          </span>
        )}
      </div>
      {problem && (
        <AtlasFallback
          message="Live Prometheus history is temporarily unavailable."
          stale={data !== null}
        />
      )}
      {!problem && data === null && (
        <p className={styles.empty} role="status">
          Loading Prometheus history…
        </p>
      )}
      {data &&
        groups.map((group) => (
          <section key={group.name} className={styles.group}>
            <h2>{group.name}</h2>
            <div className={styles.chartGrid}>
              {group.charts.map((chart) => (
                <ChartCard key={chart.title} chart={chart} data={data} />
              ))}
            </div>
          </section>
        ))}
    </>
  );
}
