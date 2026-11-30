import Image from "next/image";
import styles from "@/app/portfolio.module.css";

const imageNames = {
  github: "github.svg",
  linkedin: "linkedin.svg",
  leetcode: "leetcode.svg",
  codeforces: "codeforces.svg",
  mail: "mail.svg",
  phone: "phone.svg",
  google: "google.png",
  rimloo: "rimloo.svg",
  nyx: "nyx.png",
} as const;

export function PortfolioIcon({ name }: { name: keyof typeof imageNames }) {
  return (
    <span className={styles.portfolioIcon} data-icon={name} aria-hidden="true">
      <Image
        src={`/icons/${imageNames[name]}`}
        alt=""
        width={18}
        height={18}
        unoptimized
      />
    </span>
  );
}
