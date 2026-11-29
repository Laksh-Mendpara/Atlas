import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RunInspector } from "@/components/inspection";
import styles from "@/components/observability.module.css";

export const metadata: Metadata = { title: "ATLAS Run Inspector" };

export default async function ObserveRun({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ run?: string; view?: string; mine?: string }>;
}) {
  const { id } = await params;
  const { run, view, mine } = await searchParams;
  if (id !== "shared" && !/^[a-f0-9]{32}$/.test(id)) notFound();
  const initialRun =
    typeof run === "string" && /^[a-f0-9]{32}$/.test(run) ? run : "";
  const initialView = typeof view === "string" ? view : "";

  return (
    <section className={`frame ${styles.page}`}>
      <nav className={styles.breadcrumb} aria-label="This lab">
        <Link
          className="button secondary"
          href={id === "shared" ? "/atlas" : `/atlas/experiment/${id}`}
        >
          Back to {id === "shared" ? "shared lab" : "personal lab"}
        </Link>
      </nav>
      <h1>
        {id === "shared"
          ? "Shared jobs & activity"
          : "Personal jobs & activity"}
      </h1>
      <p className={styles.intro}>
        See task results, follow job handoffs between workers, and inspect the
        events, logs, and traces for each run.
      </p>
      <RunInspector
        key={initialRun + initialView + mine}
        experiment={id}
        initialRun={initialRun}
        initialView={initialView}
        initialMine={id === "shared" && mine === "1"}
      />
    </section>
  );
}
