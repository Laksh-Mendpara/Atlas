"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/atlas", label: "Run jobs" },
  { href: "/atlas/demo", label: "Recorded demo" },
  { href: "/atlas/case-study", label: "Case study" },
  { href: "/atlas/experiment/shared/inspect", label: "Jobs & activity" },
  { href: "/atlas/observability", label: "Live metrics" },
  { href: "/atlas/benchmarks", label: "Benchmarks" },
];

export function AtlasNav() {
  const path = usePathname();
  const experiment = path.match(/^\/atlas\/experiment\/([^/]+)/)?.[1];
  return (
    <nav className="frame atlas-nav" aria-label="ATLAS navigation">
      {links.map(({ href, label }) => {
        let target = href;
        if (experiment && href.endsWith("/inspect")) {
          target = `/atlas/experiment/${experiment}/inspect`;
        } else if (experiment && experiment !== "shared" && href === "/atlas") {
          target = `/atlas/experiment/${experiment}`;
        }
        return (
          <Link
            key={href}
            href={target}
            aria-current={path === target ? "page" : undefined}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
