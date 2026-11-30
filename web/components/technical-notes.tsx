import type { TechnicalNote } from "@/app/portfolio-content";
import styles from "@/app/portfolio.module.css";

export function TechnicalNotes({ notes }: { notes: readonly TechnicalNote[] }) {
  return (
    <dl className={styles.technicalNotes}>
      {notes.map(([topic, text]) => (
        <div key={topic}>
          <dt>{topic}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}
