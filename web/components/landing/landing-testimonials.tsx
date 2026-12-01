"use client";

import { SectionReveal, RevealItem } from "./section-reveal";
import { HoverLiftCard } from "./motion-primitives";

/**
 * Anonymous paraphrases framed as product design goals.
 * These are NOT reviews or quotes from real people.
 */
const FEATURED = {
  quote:
    "A journal where trips feel documented, not performed — open a city and see, hear, and remember the day.",
  label: "Core design goal",
};

const SMALL = [
  {
    quote: "Mapping memories to real stops should make planning a return trip easier.",
    label: "Places & routes",
  },
  {
    quote: "Family trips should live in one calm home, not scattered across chats and albums.",
    label: "Shared memories",
  },
  {
    quote: "Discovering other travelers by city and taste should feel subtle and useful.",
    label: "Discovery",
  },
];

export function LandingTestimonials() {
  return (
    <SectionReveal className="landing-section">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <RevealItem className="mb-8 max-w-xl">
          <p className="landing-eyebrow text-[var(--landing-accent)]">Product goals</p>
          <h2 className="landing-h2 font-display mt-3 text-[var(--landing-ink)]">
            What travelers want from a journal
          </h2>
          <p className="landing-body mt-3">
            Paraphrased design goals that shape Taatom. These are not reviews or quotes from real people.
          </p>
        </RevealItem>

        <RevealItem>
          <article className="rounded-[1.75rem] border border-[var(--landing-border)] bg-[var(--landing-surface)] p-8 sm:p-12">
            <p className="font-display text-2xl leading-relaxed text-[var(--landing-ink)] sm:text-3xl">
              &ldquo;{FEATURED.quote}&rdquo;
            </p>
            <p className="mt-6 text-xs font-semibold uppercase tracking-wider text-[var(--landing-accent)]">
              {FEATURED.label}
            </p>
          </article>
        </RevealItem>

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {SMALL.map((t) => (
            <RevealItem key={t.label}>
              <HoverLiftCard className="h-full">
                <article className="flex h-full flex-col rounded-2xl border border-[var(--landing-border)] bg-[var(--landing-surface)] p-5 shadow-sm">
                  <p className="flex-1 text-sm leading-relaxed text-[var(--landing-muted)]">&ldquo;{t.quote}&rdquo;</p>
                  <p className="mt-4 border-t border-[var(--landing-border)] pt-4 text-xs font-semibold uppercase tracking-wider text-[var(--landing-subtle)]">
                    {t.label}
                  </p>
                </article>
              </HoverLiftCard>
            </RevealItem>
          ))}
        </div>
      </div>
    </SectionReveal>
  );
}
