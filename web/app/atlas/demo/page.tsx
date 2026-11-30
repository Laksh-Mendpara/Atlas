import type { Metadata } from "next";
import Link from "next/link";
import { BenchmarkHighlights } from "@/components/benchmark-highlights";
import styles from "@/components/reports.module.css";

export const metadata: Metadata = {
  title: "ATLAS Recorded Recovery Demo",
  description:
    "Watch a real ATLAS run scale on Kubernetes, lose a worker, and reclaim an interrupted job.",
  alternates: { canonical: "/atlas/demo" },
};

export default function RecordedDemo() {
  return (
    <section className={`frame ${styles.page}`}>
      <p className="eyebrow">Recorded in Docker Compose</p>
      <h1>From worker crash to recovered job</h1>
      <p>
        Follow a real ATLAS run from job submission through Kubernetes scaling,
        lease expiration, and a committed result.
      </p>
      <p>
        The shared pool scaled from two to four ready pods. The first
        interrupted job was reclaimed in 6.48 seconds, and all 100 jobs finished
        with zero duplicate commits.
      </p>
      <video
        className={styles.recording}
        controls
        playsInline
        preload="none"
        poster="/atlas-media/recovery-poster.webp"
        aria-label="Screen recording of ATLAS worker recovery"
      >
        <source src="/atlas-media/recovery.webm" type="video/webm" />
        <track
          kind="captions"
          src="/atlas-media/recovery.vtt"
          srcLang="en"
          label="English"
          default
        />
        <a href="/atlas-media/recovery.webm">Download the recovery recording</a>
      </video>
      <section className={styles.transcript}>
        <h2>What happens in the recording</h2>
        <ol>
          <li>
            The browser submits a batch of 100 paced graph jobs to the shared
            pool.
          </li>
          <li>
            Queue depth drives the Kubernetes autoscaler. The lab shows desired
            and ready worker pods.
          </li>
          <li>
            A crash request reaches a worker executing jobs. Its unfinished
            attempts lose their leases.
          </li>
          <li>
            The scheduler reassigns the interrupted work. The inspector shows
            the expired and completed attempts and the stored result.
          </li>
        </ol>
      </section>
      <p className={styles.pageActions}>
        <Link className="button primary" href="/atlas">
          Open the live lab
        </Link>
        <Link className="button secondary" href="/atlas/case-study">
          Engineering case study
        </Link>
      </p>
      <BenchmarkHighlights />
    </section>
  );
}
