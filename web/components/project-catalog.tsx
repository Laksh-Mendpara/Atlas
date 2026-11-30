"use client";

import { useState } from "react";
import {
  projectCategories,
  type Project,
  type ProjectCategory,
} from "@/app/portfolio-content";
import styles from "@/app/portfolio.module.css";
import { PortfolioIcon } from "./portfolio-icon";
import { TechnicalNotes } from "./technical-notes";

export function ProjectCatalog({ projects }: { projects: Project[] }) {
  const [category, setCategory] = useState<"All" | ProjectCategory>("All");
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const visible = projects.filter(
    (project) =>
      (category === "All" || project.category === category) &&
      [
        project.title,
        project.category,
        project.summary,
        project.evidence,
        ...project.signals.flat(),
        ...project.tools,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query),
  );

  return (
    <>
      <div className={styles.catalogControls}>
        <div
          className={styles.filters}
          role="group"
          aria-label="Project category"
        >
          {(["All", ...projectCategories] as const).map((option) => (
            <button
              type="button"
              key={option}
              aria-pressed={category === option}
              onClick={() => setCategory(option)}
            >
              {option}
            </button>
          ))}
        </div>
        <label className={styles.projectSearch}>
          <span>Search projects</span>
          <input
            type="search"
            placeholder="Try Go, retrieval, or Linux"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      <p className={styles.catalogCount} role="status">
        {visible.length} of {projects.length} projects
      </p>
      <div className={styles.projects}>
        {visible.map((project) => (
          <article key={project.title}>
            <div className={styles.projectMeta}>
              <span>{project.category}</span>
              <span>{project.dates}</span>
            </div>
            <h3>{project.title}</h3>
            <p className={styles.summary}>{project.summary}</p>
            <p className={styles.projectEvidence}>{project.evidence}</p>
            <div className={styles.projectBody}>
              <TechnicalNotes notes={project.signals} />
              <ul className={styles.projectTools} aria-label="Technologies">
                {project.tools.map((tool) => (
                  <li key={tool}>{tool}</li>
                ))}
              </ul>
            </div>
            <div className={styles.projectLinks}>
              {project.links.map((link) => (
                <a
                  key={link.href}
                  className={styles.repository}
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${link.label} for ${project.title} (opens in new tab)`}
                >
                  <PortfolioIcon name="github" />
                  {link.label}
                </a>
              ))}
            </div>
          </article>
        ))}
      </div>
      {visible.length === 0 && (
        <p className="muted">No projects match those filters.</p>
      )}
    </>
  );
}
