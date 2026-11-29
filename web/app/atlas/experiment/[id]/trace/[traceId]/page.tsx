import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TraceInspector } from "@/components/inspection";
import styles from "@/components/observability.module.css";

export const metadata: Metadata = { title: "ATLAS Job Trace" };

export default async function JobTrace({
  params,
}: {
  params: Promise<{ id: string; traceId: string }>;
}) {
  const { id, traceId } = await params;
  if (
    (id !== "shared" && !/^[a-f0-9]{32}$/.test(id)) ||
    !/^[a-f0-9]{32}$/.test(traceId)
  )
    notFound();
  return (
    <section className={`frame ${styles.page}`}>
      <h1>Job trace</h1>
      <p className={styles.traceID}>{traceId}</p>
      <TraceInspector experiment={id} traceId={traceId} />
    </section>
  );
}
