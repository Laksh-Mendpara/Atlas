"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/#atlas", label: "How ATLAS works" },
  { href: "/atlas", label: "Run jobs" },
  { href: "/atlas/experiment/shared/inspect", label: "Jobs & activity" },
  { href: "/atlas/observability", label: "Live metrics" },
  { href: "/atlas/benchmarks", label: "Benchmarks" },
];

export function AtlasNav() {
  const path = usePathname();
  return (
    <nav className="frame atlas-nav" aria-label="ATLAS navigation">
      {links.map(({ href, label }) => {
        const inspector = href.endsWith("/inspect");
        const current = inspector
          ? path.includes("/atlas/experiment/") &&
            /\/(inspect|trace\/)/.test(path)
          : path === href;
        const target =
          inspector && current
            ? path.replace(/\/trace\/[^/]+$/, "/inspect")
            : href;
        return (
          <Link
            key={href}
            href={target}
            aria-current={current ? "page" : undefined}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
