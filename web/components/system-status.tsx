"use client";

import { useEffect, useState } from "react";

type Status = {
  online: boolean;
  readyWorkers: number | null;
  p95Ms: number | null;
};

export function SystemStatus() {
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const update = () => {
      fetch("/api/status", { signal: controller.signal, cache: "no-store" })
        .then((result) => (result.ok ? result.json() : null))
        .then(setStatus)
        .catch(() => {
          if (!controller.signal.aborted) setStatus(null);
        });
    };
    update();
    const interval = setInterval(update, 15000);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, []);
  return (
    <div className="system-status">
      <div>
        <span>System</span>
        <strong className={status?.online ? "online" : ""}>
          <i className="status-dot" />
          {status
            ? status.online
              ? "Operational"
              : "Unavailable"
            : "Status unavailable"}
        </strong>
      </div>
      <div>
        <span title="Ready Kubernetes worker pods across both pools">
          Ready pods
        </span>
        <strong>{status?.readyWorkers ?? "—"}</strong>
      </div>
      <div>
        <span title="95% of recent API requests finished within this time">
          API p95
        </span>
        <strong>
          {status?.p95Ms != null ? `${status.p95Ms.toFixed(1)} ms` : "—"}
        </strong>
      </div>
    </div>
  );
}
