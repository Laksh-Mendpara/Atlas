import Link from "next/link";
import { AtlasArchitecture } from "@/components/atlas-architecture";
import { ProjectCatalog } from "@/components/project-catalog";
import { SystemStatus } from "@/components/system-status";
import {
  achievements,
  codeforces,
  email,
  experience,
  githubProfile,
  leetCode,
  linkedIn,
  mobile,
  projects,
  research,
  resumePath,
} from "./portfolio-content";
import styles from "./portfolio.module.css";

export default function Home() {
  return (
    <div className="frame">
      <section className={styles.hero} id="about" aria-labelledby="hero-title">
        <div>
          <p className="eyebrow">
            <span className="small-rule" aria-hidden="true" /> Software engineer
          </p>
          <h1 id="hero-title">
            Laksh
            <br />
            <span>Mendpara</span>
          </h1>
          <div className={styles.actions}>
            <a className="button primary" href="#experience">
              Explore my work
            </a>
            <a
              className="button secondary"
              href={resumePath}
              target="_blank"
              rel="noopener noreferrer"
            >
              View résumé
            </a>
          </div>
          <div className={styles.profileLinks}>
            <a href={githubProfile} target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
            <a href={linkedIn} target="_blank" rel="noopener noreferrer">
              LinkedIn
            </a>
            <a href={leetCode} target="_blank" rel="noopener noreferrer">
              LeetCode
            </a>
            <a href={codeforces} target="_blank" rel="noopener noreferrer">
              Codeforces
            </a>
          </div>
        </div>
        <aside className={styles.runtime} aria-labelledby="atlas-preview">
          <div className={styles.runtimeHeader}>
            <span className={styles.runtimeMark} aria-hidden="true" />
            <div>
              <strong id="atlas-preview">ATLAS</strong>
              <span>An interactive Kubernetes lab</span>
            </div>
          </div>
          <div className={styles.runtimeIntro}>
            <p>
              I built a job scheduler into this portfolio to show how background
              work behaves under load. Run a batch, watch Kubernetes add
              workers, and see how the scheduler finishes jobs after a worker
              crashes.
            </p>
            <div className={styles.runtimeLinks}>
              <Link className="button primary" href="/atlas">
                Run jobs
              </Link>
              <a className="button secondary" href="#atlas">
                How it works
              </a>
            </div>
          </div>
          <SystemStatus />
        </aside>
      </section>

      <figure className={styles.quote}>
        <span aria-hidden="true">“</span>
        <blockquote>
          I don’t do what I like. I do what needs to be done.
        </blockquote>
      </figure>

      <section
        className={styles.section}
        id="achievements"
        aria-labelledby="achievements-title"
      >
        <div className={styles.sectionHeading}>
          <h2 id="achievements-title">Achievements</h2>
        </div>
        <ul className={styles.achievements}>
          {achievements.map(({ rank, title, event, result, tone }) => (
            <li key={title} data-tone={tone}>
              <span className={styles.rank}>{rank}</span>
              <span className={styles.event}>{event}</span>
              <h3>{title}</h3>
              <p>{result}</p>
            </li>
          ))}
        </ul>
      </section>

      <section
        className={styles.section}
        id="experience"
        aria-labelledby="experience-title"
      >
        <div className={styles.sectionHeading}>
          <h2 id="experience-title">Experience</h2>
        </div>
        <ol className={styles.experience}>
          {experience.map(
            ({ company, role, dates, title, context, decisions, evidence }) => (
              <li key={company}>
                <div className={styles.experienceIdentity}>
                  <p className={styles.company}>{company}</p>
                  <p className={styles.role}>{role}</p>
                  <span className={styles.dates}>{dates}</span>
                </div>
                <article>
                  <h3>{title}</h3>
                  <p className={styles.summary}>{context}</p>
                  <ul className={styles.experienceDecisions}>
                    {decisions.map((decision) => (
                      <li key={decision}>{decision}</li>
                    ))}
                  </ul>
                  <Evidence items={evidence} />
                </article>
              </li>
            ),
          )}
        </ol>
      </section>

      <section
        className={styles.section}
        id="projects"
        aria-labelledby="projects-title"
      >
        <div className={styles.sectionHeading}>
          <h2 id="projects-title">Projects</h2>
        </div>
        <ProjectCatalog projects={projects} />
      </section>

      <section
        className={styles.section}
        id="research"
        aria-labelledby="research-title"
      >
        <div className={styles.sectionHeading}>
          <h2 id="research-title">Research</h2>
        </div>
        <div className={styles.research}>
          {research.map(
            ({
              title,
              subtitle,
              dates,
              summary,
              findings,
              credit,
              evidence,
              href,
            }) => (
              <article key={title}>
                <p className={styles.dates}>{dates}</p>
                <h3>
                  {title}
                  <span>{subtitle}</span>
                </h3>
                <p className={styles.summary}>{summary}</p>
                <ul className={styles.experienceDecisions}>
                  {findings.map((finding) => (
                    <li key={finding}>{finding}</li>
                  ))}
                </ul>
                <Evidence items={evidence} />
                <div className={styles.researchCredit}>
                  <p>{credit}</p>
                  <a
                    className={styles.repository}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`GitHub for ${title} (opens in new tab)`}
                  >
                    GitHub
                  </a>
                </div>
              </article>
            ),
          )}
        </div>
      </section>

      <section
        className={styles.atlas}
        id="atlas"
        aria-labelledby="atlas-title"
      >
        <div className={styles.atlasIntro}>
          <div>
            <p className="eyebrow">
              <span className="small-rule" aria-hidden="true" /> Live portfolio
              infrastructure
            </p>
            <h2 id="atlas-title">ATLAS</h2>
            <p className={styles.atlasDescription}>
              The live Kubernetes job lab behind this portfolio. Run a workload,
              watch the worker pool scale, and follow a failed job through
              recovery.
            </p>
          </div>
          <div className={styles.atlasNavigation}>
            <Link className="button primary" href="/atlas">
              Open shared lab
            </Link>
            <Link
              className="button secondary"
              href="/atlas/experiment/shared/inspect"
            >
              Browse jobs &amp; activity
            </Link>
            <Link className="button secondary" href="/atlas/observability">
              Live metrics
            </Link>
            <Link className="button secondary" href="/atlas/benchmarks">
              Benchmark results
            </Link>
          </div>
        </div>
        <AtlasArchitecture />
      </section>

      <section
        className={styles.resume}
        id="resume"
        aria-labelledby="resume-title"
      >
        <div>
          <h2 id="resume-title">Software engineering résumé</h2>
          <p>Experience, selected projects, and achievements in one PDF.</p>
        </div>
        <div className={styles.actions}>
          <a
            className="button primary"
            href={resumePath}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open PDF
          </a>
        </div>
      </section>
      <section
        className={styles.contact}
        id="contact"
        aria-labelledby="contact-title"
      >
        <div>
          <h2 id="contact-title">Contact</h2>
          <div className={styles.contactDetails}>
            <a href={`mailto:${email}`}>{email}</a>
            <a href={`tel:${mobile.dial}`}>{mobile.display}</a>
          </div>
        </div>
        <div className={styles.runtimeLinks}>
          <a
            className="button secondary"
            href={linkedIn}
            target="_blank"
            rel="noopener noreferrer"
          >
            LinkedIn
          </a>
          <a
            className="button secondary"
            href={githubProfile}
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub
          </a>
        </div>
      </section>
    </div>
  );
}

function Evidence({ items }: { items: { value: string; label: string }[] }) {
  return (
    <dl className={styles.evidence}>
      {items.map(({ value, label }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
