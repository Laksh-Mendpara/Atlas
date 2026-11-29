import type { Metadata } from "next";
import { RuntimeMetrics } from "@/components/runtime-metrics";
import styles from "@/components/observability.module.css";

export const metadata: Metadata = { title: "ATLAS Runtime Metrics" };
export default function Observability() {
  return (
    <section className={`frame ${styles.page}`}>
      <h1>Runtime metrics</h1>
      <p className={styles.intro}>
        Inspect the actual Prometheus history for the shared job queue,
        Kubernetes worker pools, and portfolio API.
      </p>
      <RuntimeMetrics />
    </section>
  );
}
