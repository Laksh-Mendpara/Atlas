import Link from "next/link";
import type { Project } from "@/app/portfolio-content";
import styles from "@/app/portfolio.module.css";
import { PortfolioIcon } from "./portfolio-icon";
import { TechnicalNotes } from "./technical-notes";

export function ProjectCards({
  projects,
  featured = false,
}: {
  projects: Project[];
  featured?: boolean;
}) {
  return (
    <div
      className={
        featured
          ? `${styles.projects} ${styles.featuredProjects}`
          : styles.projects
      }
    >
      {projects.map((project) => (
        <article key={project.title}>
          <div className={styles.projectMeta}>
            <span>{project.category}</span>
            <span>{project.dates}</span>
          </div>
          <h3>{project.title}</h3>
          <p className={styles.summary}>{project.summary}</p>
          <p className={styles.projectEvidence}>{project.evidence}</p>
          <div className={styles.projectLinks}>
            {project.links.map(({ label, href }) =>
              href.startsWith("/") ? (
                <Link
                  key={href}
                  className={styles.repository}
                  href={href}
                  aria-label={`${label} for ${project.title}`}
                >
                  {label}
                </Link>
              ) : (
                <a
                  key={href}
                  className={styles.repository}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${label} for ${project.title} (opens in new tab)`}
                >
                  <PortfolioIcon name="github" />
                  {label}
                </a>
              ),
            )}
          </div>
          <div className={styles.projectBody}>
            <TechnicalNotes notes={project.signals} />
            <ul className={styles.projectTools} aria-label="Technologies">
              {project.tools.map((tool) => (
                <li key={tool}>{tool}</li>
              ))}
            </ul>
          </div>
        </article>
      ))}
    </div>
  );
}
