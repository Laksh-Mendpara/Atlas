import { AtlasNav } from "@/components/atlas-nav";

export default function AtlasLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <AtlasNav />
      {children}
    </>
  );
}
