"use client";

import { useEffect } from "react";
import { onCLS, onINP, onLCP, onTTFB, type Metric } from "web-vitals";

let configured = false;

export function WebVitals() {
  useEffect(() => {
    if (configured) return;
    configured = true;
    function report({ name, value }: Metric) {
      void fetch("/api/telemetry/vitals", {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, value }),
      }).catch(() => undefined);
    }
    onCLS(report);
    onINP(report);
    onLCP(report);
    onTTFB(report);
  }, []);
  return null;
}
