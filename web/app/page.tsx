import Link from "next/link";
import { ContactForm } from "@/components/contact-form";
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
          </p>
          <h1 id="hero-title">
            Laksh <span>Mendpara</span>
          </h1>
          <p className={styles.heroFocus}>
            Backend infrastructure, distributed systems, and applied AI.
          </p>
          <p className={styles.heroExperience}>
            <PortfolioIcon name="google" />
            <span>
              Former Software Engineering Intern at <strong>Google</strong>
            </span>
          </p>
          <p className={`${styles.availability} ${styles.heroAvailability}`}>
            {availability}
          </p>
          <div className={styles.heroActions}>
            <a
              className="button primary"
              href={resumePath}
              target="_blank"
              rel="noopener noreferrer"
            >
              View résumé
            </a>
            <a className={styles.textLink} href="#experience">
              Explore my work
            </a>
          </div>
        </div>
        <aside className={styles.runtime} aria-labelledby="atlas-preview">
          <h2 className={styles.runtimeTitle} id="atlas-preview">
            <span className={styles.runtimeMark} aria-hidden="true" />
            ATLAS
          </h2>
          <p className={styles.runtimeSubtitle}>
            Live Go scheduler on Kubernetes
          </p>
          <p className={styles.runtimeSummary}>
            Run jobs, watch the worker pool scale, and trace a retry after a
            worker crashes.
          </p>
          <div className={styles.heroActions}>
            <Link className="button secondary" href="/atlas">
              Try ATLAS
            </Link>
            <Link className={styles.textLink} href="/atlas/demo">
              Watch recovery
            </Link>
          </div>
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
                  <Evidence items={evidence} />
                  <ul className={styles.experienceDecisions}>
                    {decisions.map((decision) => (
                      <li key={decision}>{decision}</li>
                    ))}
                  </ul>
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
            <div className={styles.atlasActions}>
              <Link className="button primary" href="/atlas">
                Run the live demo
              </Link>
              <Link className="button secondary" href="/atlas/case-study">
                Engineering case study
              </Link>
              <nav
                className={styles.atlasNavigation}
                aria-label="ATLAS resources"
              >
                <Link className={styles.textLink} href="/atlas/demo">
                  Watch recovery
                </Link>
                <Link
                  className={styles.textLink}
                  href="/atlas/experiment/shared/inspect"
                >
                  Jobs &amp; activity
                </Link>
                <a className={styles.textLink} href={atlasSource} download>
                  Download source
                </a>
              </nav>
            </div>
          </div>
          <BenchmarkHighlights />
          <AtlasArchitecture heading="h4" />
          <SystemStatus />
        </section>
        <ProjectCards projects={featuredProjects} />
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
        <div className={styles.achievementLinks}>
          <a
            className={styles.textLink}
            href={leetCode}
            target="_blank"
            rel="noopener noreferrer"
          >
            750+ LeetCode problems solved
          </a>
        </div>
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
        <ContactForm />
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
