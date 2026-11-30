import type { Metadata } from "next";
import { ProjectCatalog } from "@/components/project-catalog";
import { atlasProject, projects } from "@/app/portfolio-content";
import styles from "@/components/reports.module.css";

export const metadata: Metadata = {
  title: "Engineering Projects",
  description:
    "Distributed systems, data infrastructure, systems programming, and applied AI projects by Laksh Mendpara.",
  alternates: { canonical: "/projects" },
};

export default function Projects() {
  return (
    <section className={`frame ${styles.page}`}>
      <h1>Projects</h1>
      <p>Browse the project archive by category, technology, or keyword.</p>
      <ProjectCatalog projects={[atlasProject, ...projects]} />
    </section>
  );
}
