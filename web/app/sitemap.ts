import type { MetadataRoute } from "next";
import { siteUrl } from "./site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    "/",
    "/projects",
    "/atlas",
    "/atlas/case-study",
    "/atlas/demo",
    "/atlas/benchmarks",
  ].map((path) => ({ url: new URL(path, siteUrl).href }));
}
