import Link from "next/link";
import { AtlasArchitecture } from "@/components/atlas-architecture";
import { ProjectCards } from "@/components/project-cards";
import { BenchmarkHighlights } from "@/components/benchmark-highlights";
import type { Metadata } from "next";
import { PortfolioIcon } from "@/components/portfolio-icon";
import { SystemStatus } from "@/components/system-status";
import { TechnicalNotes } from "@/components/technical-notes";
import {
  achievements,
  atlasProject,
  atlasSource,
  availability,
  featuredProjects,
  githubProfile,
  linkedIn,
  technicalSkills,
  email,
  experience,
  leetCode,
  mobile,
  profiles,
  research,
  resumePath,
} from "./portfolio-content";
import styles from "./portfolio.module.css";
import { siteUrl } from "./site";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const profileSchema = {
  "@context": "https://schema.org",
  "@type": "ProfilePage",
  mainEntity: {
    "@type": "Person",
    name: "Laksh Mendpara",
    url: siteUrl.href,
    jobTitle: "Software Engineer",
    affiliation: { "@type": "CollegeOrUniversity", name: "IIT Jodhpur" },
    sameAs: profiles.map(({ href }) => href),
  },
};

export default function Home() {
  return (
    <div className="frame">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(profileSchema).replace(/</g, "\\u003c"),
        }}
      />
      <section className={styles.hero} id="about" aria-labelledby="hero-title">
        <div>
          <p className="eyebrow">
            <span className="small-rule" aria-hidden="true" /> Software engineer
            · IIT Jodhpur CSE ’27
          </p>
          <h1 id="hero-title">
            Laksh <span>Mendpara</span>
          </h1>
          <div className={styles.heroCredentials}>
            <p>
              <PortfolioIcon name="google" /> Former Google SWE intern
            </p>
            <p>Backend infrastructure, distributed systems, and applied AI.</p>
            <p className={styles.availability}>{availability}</p>
          </div>
          <div className={styles.actions}>
            <a className="button secondary" href="#experience">
              Explore my work
            </a>
            <a
              className="button primary"
              href={resumePath}
              target="_blank"
              rel="noopener noreferrer"
            >
              View résumé
            </a>
            <Link className={`button ${styles.atlasQuickLink}`} href="/atlas">
              Try ATLAS
            </Link>
            <Link className="button secondary" href="/atlas/demo">
              Watch recovery
            </Link>
          </div>
          <ul className={styles.heroCredentialsList}>
            <li>
              <a href="#achievements">
                <strong>Gold + Silver</strong>
                <span>Inter-IIT Tech Meet</span>
              </a>
            </li>
            <li>
              <a href={leetCode} target="_blank" rel="noopener noreferrer">
                <strong>750+</strong>
                <span>LeetCode problems solved</span>
              </a>
            </li>
          </ul>
          <nav
            className={styles.heroProfiles}
            aria-label="Professional profiles"
          >
            <a href={githubProfile} target="_blank" rel="noopener noreferrer">
              <PortfolioIcon name="github" /> GitHub
            </a>
            <a href={linkedIn} target="_blank" rel="noopener noreferrer">
              <PortfolioIcon name="linkedin" /> LinkedIn
            </a>
          </nav>
        </div>
        <aside className={styles.runtime} aria-labelledby="atlas-preview">
          <div className={styles.runtimeHeader}>
            <span className={styles.runtimeMark} aria-hidden="true" />
            <div>
              <strong id="atlas-preview">ATLAS</strong>
              <span>A live demo of my Go scheduler on Kubernetes</span>
            </div>
          </div>
          <div className={styles.runtimeIntro}>
            <h2 className={styles.runtimeTitle}>
              Run a workload. Break a worker.
            </h2>
            <ol className={styles.previewSteps}>
              <li>Submit 100 graph jobs.</li>
              <li>Watch Kubernetes add worker pods.</li>
              <li>Crash a worker and trace the job’s retry.</li>
            </ol>
            <div className={styles.runtimeLinks}>
              <Link className="button primary" href="/atlas">
                Try the live lab
              </Link>
              <Link className="button secondary" href="/atlas/demo">
                Watch recovery
              </Link>
            </div>
            <BenchmarkHighlights />
          </div>
          <SystemStatus />
        </aside>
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
            ({ company, logo, role, dates, context, decisions, evidence }) => (
              <li key={company}>
                <div className={styles.experienceIdentity}>
                  <h3 className={styles.company}>
                    <PortfolioIcon name={logo} />
                    {company}
                  </h3>
                  <p className={styles.role}>{role}</p>
                  <span className={styles.dates}>{dates}</span>
                </div>
                <div>
                  <p className={styles.summary}>{context}</p>
                  <ul className={styles.experienceDecisions}>
                    {decisions.map((decision) => (
                      <li key={decision}>{decision}</li>
                    ))}
                  </ul>
                  <Evidence items={evidence} />
                </div>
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
        <section
          className={styles.atlas}
          id="atlas"
          aria-labelledby="atlas-title"
        >
          <div className={styles.atlasIntro}>
            <div>
              <p className="eyebrow">
                <span className="small-rule" aria-hidden="true" /> Distributed
                job scheduler
              </p>
              <h3 id="atlas-title">ATLAS</h3>
              <p className={styles.atlasDescription}>{atlasProject.summary}</p>
            </div>
            <div className={styles.atlasNavigation}>
              <Link className="button primary" href="/atlas">
                Run the live demo
              </Link>
              <Link
                className="button secondary"
                href="/atlas/experiment/shared/inspect"
              >
                Browse jobs &amp; activity
              </Link>
              <Link className="button secondary" href="/atlas/demo">
                Watch recovery
              </Link>
              <Link className="button secondary" href="/atlas/case-study">
                Engineering case study
              </Link>
              <Link className="button secondary" href="/atlas/benchmarks">
                Benchmark results
              </Link>
              <a className="button secondary" href={atlasSource} download>
                Download source
              </a>
            </div>
          </div>
          <AtlasArchitecture heading="h4" />
        </section>
        <ProjectCards projects={featuredProjects} featured />
        <Link
          className={`button secondary ${styles.allProjects}`}
          href="/projects"
        >
          View all projects
        </Link>
      </section>

      <section
        className={styles.section}
        id="achievements"
        aria-labelledby="achievements-title"
      >
        <div className={styles.sectionHeading}>
          <h2 id="achievements-title">Achievements</h2>
        </div>
        <ul className={styles.achievements}>
          {achievements.map(
            ({ rank, title, event, result, tone, certificate }) => (
              <li key={title} data-tone={tone}>
                <span className={styles.rank}>{rank}</span>
                <span className={styles.event}>{event}</span>
                <h3>{title}</h3>
                <p>{result}</p>
                {certificate && (
                  <a
                    className={styles.repository}
                    href={certificate}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View certificate
                  </a>
                )}
              </li>
            ),
          )}
        </ul>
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
              publication,
              advisor,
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
                <Evidence items={evidence} />
                <div className={styles.researchBody}>
                  <TechnicalNotes notes={findings} />
                  <div className={styles.researchCredit}>
                    {publication && <p>{publication}</p>}
                    <p>Advisor Prof. {advisor.name}</p>
                    <a
                      className={styles.repository}
                      href={advisor.scholar}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Google Scholar for ${advisor.name} (opens in new tab)`}
                    >
                      Google Scholar
                    </a>
                  </div>
                </div>
                <div className={styles.projectLinks}>
                  <a
                    className={styles.repository}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`GitHub for ${title} (opens in new tab)`}
                  >
                    <PortfolioIcon name="github" />
                    GitHub
                  </a>
                </div>
              </article>
            ),
          )}
        </div>
      </section>

      <section
        className={styles.section}
        id="skills"
        aria-labelledby="skills-title"
      >
        <div className={styles.sectionHeading}>
          <h2 id="skills-title">Technical skills</h2>
        </div>
        <dl className={styles.skills}>
          {technicalSkills.map(([area, tools]) => (
            <div key={area}>
              <dt>{area}</dt>
              <dd>{tools}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section
        className={styles.resume}
        id="resume"
        aria-labelledby="resume-title"
      >
        <div>
          <h2 id="resume-title">Software engineering résumé</h2>
          <p>Experience, projects, and achievements in one PDF.</p>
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
          <p className={styles.availability}>{availability}</p>
          <div className={styles.contactDetails}>
            <a href={`mailto:${email}`}>
              <PortfolioIcon name="mail" />
              <span>{email}</span>
            </a>
            <a href={`tel:${mobile.dial}`}>
              <PortfolioIcon name="phone" />
              <span>{mobile.display}</span>
            </a>
          </div>
        </div>
        <ProfileLinks />
      </section>
    </div>
  );
}

function ProfileLinks() {
  return (
    <nav className={styles.profileLinks} aria-label="Laksh Mendpara’s profiles">
      {profiles.map(({ name, handle, href, icon }) => (
        <a href={href} key={name} target="_blank" rel="noopener noreferrer">
          <PortfolioIcon name={icon} />
          <div>
            <strong>{name}</strong>
            <span>{handle}</span>
          </div>
        </a>
      ))}
    </nav>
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
