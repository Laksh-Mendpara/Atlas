import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Lab } from "@/components/lab";
export const metadata: Metadata = { title: "ATLAS Experiment" };

export default async function Experiment({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (id === "shared") redirect("/atlas");
  if (!/^[a-f0-9]{32}$/.test(id)) notFound();
  return <Lab initialId={id} />;
}
