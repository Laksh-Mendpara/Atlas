"use client";

import { useState, type FormEvent } from "react";
import styles from "@/app/portfolio.module.css";

export function ContactForm() {
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    setPending(true);
    setNotice("");
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
        signal: AbortSignal.timeout(20000),
      });
      if (response.status === 204) {
        form.reset();
        setNotice("Message sent.");
      } else {
        setNotice(
          response.status === 429
            ? "Too many messages. Please try again in a minute or use the email link."
            : "Could not send your message. Please try again or use the email link.",
        );
      }
    } catch {
      setNotice("Could not confirm delivery. You can use the email link to follow up.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className={styles.contactForm} method="post" action="/api/contact" onSubmit={submit}>
      <h3>Send a message</h3>
      <label>Name <input name="name" autoComplete="name" maxLength={100} required /></label>
      <label>Your email address <input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
      <label>Message <textarea name="message" rows={5} maxLength={1500} required /></label>
      <button className="button primary" type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send message"}
      </button>
      <p role="status">{notice}</p>
    </form>
  );
}
