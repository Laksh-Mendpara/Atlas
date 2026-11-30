import type { Metadata } from "next";
import { Lab } from "@/components/lab";
export const metadata: Metadata = {
  title: "ATLAS Shared Worker Lab",
  description:
    "Run compute jobs on Kubernetes and observe autoscaling, worker failure, and job recovery in a live distributed scheduler.",
  alternates: { canonical: "/atlas" },
};
export default function Atlas() {
  return <Lab initialId="shared" />;
}
