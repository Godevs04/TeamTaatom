"use client";

import { FadeIn } from "./fade-in";

const POINTS = [
  { title: "Journals, not just albums", body: "Group posts into trips that read day by day." },
  { title: "Tied to real places", body: "Pin memories to locations and revisit routes later." },
  { title: "You control privacy", body: "Choose public, followers-only, or private per post." },
] as const;

/** Honest product copy — no user counts or fabricated metrics. */
export function StatsSection() {
  return (
    <section id="community" className="border-y border-[var(--landing-border)] bg-white/60 py-14 sm:py-16">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:grid-cols-3 sm:gap-6 sm:px-6 lg:px-8">
        {POINTS.map((p, i) => (
          <FadeIn key={p.title} delay={i * 0.08}>
            <div className="text-center sm:text-left">
              <p className="font-display text-2xl font-semibold tracking-tight text-[var(--landing-ink)]">{p.title}</p>
              <p className="mt-2 text-[15px] text-[var(--landing-muted)]">{p.body}</p>
            </div>
          </FadeIn>
        ))}
      </div>
    </section>
  );
}
