import Link from "next/link";
import styles from "./reports.module.css";

export function AtlasFallback({
  message,
  stale = false,
}: {
  message: string;
  stale?: boolean;
}) {
  return (
    <div className={`${styles.empty} ${styles.fallback}`}>
      <p role="status">
        {message}
        {stale && " The last available readings are shown below."}
      </p>
      <div className={styles.pageActions}>
        <Link className="button primary" href="/atlas/demo">
          Watch recorded recovery
        </Link>
        <Link className="button secondary" href="/atlas/benchmarks">
          See benchmark results
        </Link>
      </div>
    </div>
  );
}
