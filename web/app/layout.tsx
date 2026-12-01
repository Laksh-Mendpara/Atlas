import type { Metadata } from "next";
import Link from "next/link";
import Script from "next/script";
import { PortfolioIcon } from "@/components/portfolio-icon";
import { WebVitals } from "@/components/web-vitals";
import { githubProfile, resumePath } from "./portfolio-content";
import { siteUrl, siteDescription } from "./site";
import "./globals.css";
import styles from "./portfolio.module.css";

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: {
    default: "Laksh Mendpara · Software Engineer",
    template: "%s · Laksh Mendpara",
  },
  description: siteDescription,
  openGraph: {
    type: "website",
    siteName: "Laksh Mendpara",
    title: "Laksh Mendpara · Backend and Infrastructure Engineer",
    description: siteDescription,
  },
  twitter: {
    card: "summary",
    title: "Laksh Mendpara · Software Engineer",
    description: siteDescription,
  },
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
              <Link href="/#atlas" className="nav-lab">
                ATLAS
              </Link>
              <Link href="/#achievements">Achievements</Link>
              <Link href="/#research">Research</Link>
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
        <main id="main" tabIndex={-1}>
          {children}
        </main>
        <footer className="frame site-footer">
          <Link href="/">Laksh Mendpara</Link>
          <div>
            <Link href="/#atlas">ATLAS runtime</Link>
            <Link href="/#contact">Contact</Link>
            <a
              className={styles.footerProfile}
              href={githubProfile}
              target="_blank"
              rel="noopener noreferrer"
            >
              <PortfolioIcon name="github" />
              GitHub
            </a>
            <a href={resumePath} target="_blank" rel="noopener noreferrer">
              Résumé
            </a>
          </div>
        </footer>
        <WebVitals />
        {process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID && (
          <Script
            src="https://cloud.umami.is/script.js"
            data-website-id={process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID}
            data-domains="lakshmendpara.devs.surf"
            data-do-not-track="true"
            strategy="afterInteractive"
          />
        )}
      </body>
    </html>
  );
}
