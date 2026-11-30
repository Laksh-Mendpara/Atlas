"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "./lab-api";

type Status = {
  online: boolean;
  readyWorkers: number | null;
  p95Ms: number | null;
};

export function SystemStatus() {
  const [status, setStatus] = useState<Status | "offline" | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const update = () => {
      api<Status>("/api/status", { signal: controller.signal })
        .then((result) => setStatus(result.online ? result : "offline"))
        .catch(() => {
          if (!controller.signal.aborted) setStatus("offline");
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
    <div className="system-status" role="status">
      <div>
        <span>Live lab</span>
        <strong className={status && status !== "offline" ? "online" : ""}>
          <i className="status-dot" aria-hidden="true" />
          {status === "offline"
            ? "Temporarily offline"
            : status
              ? "Operational"
              : "Checking availability"}
        </strong>
      </div>
      {status === "offline" && (
        <div>
          <Link href="/atlas/demo">Watch recording</Link>
        </div>
      )}
      {status && status !== "offline" && (
        <>
          <div>
            <span title="Ready Kubernetes worker pods across both pools">
              Ready pods
            </span>
            <strong>{status.readyWorkers ?? "No data"}</strong>
          </div>
          <div>
            <span title="95% of recent API requests finished within this time">
              API p95
            </span>
            <strong>
              {status.p95Ms != null
                ? `${status.p95Ms.toFixed(1)} ms`
                : "No samples"}
            </strong>
          </div>
        </>
      )}
    </div>
  );
}
