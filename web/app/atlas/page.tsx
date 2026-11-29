import type { Metadata } from "next";
import { Lab } from "@/components/lab";
export const metadata: Metadata = { title: "ATLAS Shared Worker Lab" };
export default function Atlas() {
  return <Lab initialId="shared" />;
}
