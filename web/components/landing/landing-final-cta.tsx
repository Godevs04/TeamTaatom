"use client";

import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Bookmark, Music2, PenLine, Share2 } from "lucide-react";
import { SectionReveal, RevealItem } from "./section-reveal";
import { LANDING_IMAGES } from "@/lib/landing-images";
import { MagneticButton } from "./magnetic-button";
import { AnimatedRoutePath, FloatingMotion } from "./motion-primitives";

const ACTIONS = [
  { label: "Save places", icon: Bookmark, top: "18%", right: "14%" },
  { label: "Add music", icon: Music2, top: "38%", right: "6%" },
  { label: "Write moments", icon: PenLine, top: "58%", right: "10%" },
  { label: "Share stories", icon: Share2, top: "76%", right: "18%" },
] as const;

const FOOTER_COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "/locale", label: "Explore places" },
      { href: "/features", label: "Features" },
      { href: "/guides", label: "Travel guides" },
      { href: "/blog", label: "Blog" },
      { href: "/download", label: "Download the app" },
      { href: "/auth/register", label: "Create an account" },
      { href: "/auth/login", label: "Log in" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About Taatom" },
      { href: "/help", label: "Help center" },
      { href: "/editorial-standards", label: "Editorial standards" },
      { href: "/contact", label: "Contact us" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/community-guidelines", label: "Community Guidelines" },
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/terms", label: "Terms of Service" },
      { href: "/copyrights", label: "Copyright" },
      { href: "/child-safety", label: "Child Safety" },
    ],
  },
] as const;

export function LandingFinalCta() {
  return (
    <section className="relative overflow-hidden">
      <div className="relative min-h-[520px] sm:min-h-[580px]">
        <Image
          src={LANDING_IMAGES.ctaBackground}
          alt=""
          fill
          className="object-cover"
          sizes="100vw"
          priority={false}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0c1424]/95 via-[#0c1424]/70 to-[#0c1424]/45" aria-hidden />

        <SectionReveal className="relative flex min-h-[520px] flex-col justify-center py-20 sm:min-h-[580px] sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid items-center gap-12 lg:grid-cols-2">
              <RevealItem>
                <h2 className="landing-h2 font-display max-w-lg text-white">
                  Your next trip is a story waiting to be written.
                </h2>
                <p className="mt-5 max-w-md text-[1rem] leading-relaxed text-white/80">
                  Start a journal for the trip ahead — or the one you still talk about. It&apos;s free on iPhone, Android and the web.
                </p>
                <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <MagneticButton
                    href="/auth/register"
                    className="bg-white text-[var(--landing-ink)] !shadow-[0_12px_40px_rgba(0,0,0,0.2)]"
                  >
                    <span className="inline-flex items-center gap-2">
                      Start your first journal
                      <ArrowRight className="h-4 w-4" aria-hidden />
                    </span>
                  </MagneticButton>
                  <MagneticButton
                    href="/download"
                    variant="secondary"
                    className="border-white/40 !bg-white/10 text-white backdrop-blur-sm hover:!bg-white/20"
                  >
                    Get the app
                  </MagneticButton>
                </div>
              </RevealItem>

              <RevealItem className="relative hidden min-h-[320px] lg:block">
                <svg className="absolute inset-0 h-full w-full" viewBox="0 0 400 360" aria-hidden>
                  <AnimatedRoutePath d="M 200 180 Q 260 120 320 80" strokeWidth={1.2} strokeOpacity={0.5} delay={0.2} />
                  <AnimatedRoutePath d="M 200 180 Q 280 200 340 240" strokeWidth={1} strokeOpacity={0.35} delay={0.4} />
                  <AnimatedRoutePath d="M 200 180 Q 120 200 60 260" strokeWidth={1} strokeOpacity={0.35} delay={0.3} />
                </svg>
                {ACTIONS.map((action, i) => {
                  const Icon = action.icon;
                  return (
                    <motion.div
                      key={action.label}
                      className="absolute"
                      style={{ top: action.top, right: action.right }}
                      initial={{ opacity: 0, x: 20 }}
                      whileInView={{ opacity: 1, x: 0 }}
                      viewport={{ once: true }}
                      transition={{ delay: 0.2 + i * 0.1, duration: 0.55 }}
                    >
                      <FloatingMotion duration={4.5 + i * 0.4} y={5} delay={i * 0.12}>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-white/15 px-3 py-1.5 text-[12px] font-medium text-white backdrop-blur-sm">
                            {action.label}
                          </span>
                          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[var(--landing-ink)] shadow-lg">
                            <Icon className="h-4 w-4" aria-hidden />
                          </span>
                        </div>
                      </FloatingMotion>
                    </motion.div>
                  );
                })}
              </RevealItem>
            </div>
          </div>
        </SectionReveal>
      </div>

      <footer className="relative z-10 border-t border-white/10 bg-[#0f1419] text-[#e2e8f0]">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.4fr_repeat(3,1fr)] lg:px-8">
          <div className="col-span-2 max-w-xs lg:col-span-1">
            <Link href="/" className="inline-flex items-center gap-2">
              <Image src="/icon.png" alt="" width={28} height={28} className="h-7 w-7 rounded-md" />
              <span className="font-display text-[1.0625rem] font-medium text-white">Taatom</span>
            </Link>
            <p className="mt-4 text-[13px] leading-relaxed text-[#cbd5e1]">
              A travel journal for places, music and moments — on iOS, Android and the web.
            </p>
          </div>

          {FOOTER_COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#cbd5e1]">{col.title}</p>
              <ul className="mt-4 space-y-2.5 text-[13px]">
                {col.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="transition-colors hover:text-white">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="border-t border-white/10">
          <p className="mx-auto max-w-7xl px-4 py-5 text-center text-[12px] text-[#cbd5e1] sm:px-6 sm:text-left lg:px-8">
            © {new Date().getFullYear()} Taatom. All rights reserved.
          </p>
        </div>
      </footer>
    </section>
  );
}
