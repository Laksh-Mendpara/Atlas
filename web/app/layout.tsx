import type { Metadata } from "next";
import Link from "next/link";
import { WebVitals } from "@/components/web-vitals";
import { githubProfile, resumePath } from "./portfolio-content";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Laksh Mendpara · Software Engineer",
    template: "%s · Laksh Mendpara",
  },
  description:
    "Laksh Mendpara’s software engineering portfolio, résumé, achievements, and live ATLAS runtime.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <header className="site-header">
          <div className="frame header-inner">
            <Link className="brand" href="/" aria-label="Laksh Mendpara, home">
              <span className="brand-mark" aria-hidden="true">
                LM
              </span>
              Laksh Mendpara
            </Link>
            <nav aria-label="Main navigation">
              <Link href="/#experience">Experience</Link>
              <Link href="/#projects">Projects</Link>
              <Link href="/#research">Research</Link>
              <Link href="/#achievements">Achievements</Link>
              <Link href="/#atlas" className="nav-lab">
                ATLAS
              </Link>
              <Link href="/#contact">Contact</Link>
            </nav>
            <a
              href={resumePath}
              target="_blank"
              rel="noopener noreferrer"
              className="header-resume"
            >
              Résumé <span>PDF</span>
            </a>
          </div>
        </header>
        <main id="main">{children}</main>
        <footer className="frame site-footer">
          <Link href="/">Laksh Mendpara</Link>
          <div>
            <Link href="/#atlas">ATLAS runtime</Link>
            <Link href="/#contact">Contact</Link>
            <a href={githubProfile} target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
            <a href={resumePath} target="_blank" rel="noopener noreferrer">
              Résumé
            </a>
          </div>
        </footer>
        <WebVitals />
      </body>
    </html>
  );
}
