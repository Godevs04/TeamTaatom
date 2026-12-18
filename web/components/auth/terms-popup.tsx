"use client";

import { motion } from "framer-motion";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

const TERMS_FULL_URL = "https://www.taatom.com/terms";

export function TermsPopup({ onClose }: { onClose: () => void }) {
  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22 }}
      onClick={onClose}
    >
      <motion.div
        className="ui-modal relative max-h-[85vh] w-full max-w-lg overflow-hidden rounded-[1.25rem] border border-slate-200/90 shadow-premium"
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
          <div className="sticky top-0 flex items-center justify-between border-b border-slate-200/80 bg-white px-5 py-4 dark:bg-zinc-900">
            <h2 id="terms-title" className="font-display text-lg font-semibold text-slate-900">
              Terms of Service
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="max-h-[calc(85vh-4.5rem)] space-y-4 overflow-y-auto px-5 py-4 text-sm text-readable">
            <p>By using Taatom you agree to these Terms. If you disagree, you may not use the App.</p>
            <div>
              <h3 className="font-semibold text-slate-900">Account</h3>
              <ul className="mt-1 list-inside list-disc space-y-0.5">
                <li>You must be at least 12 years old</li>
                <li>Provide accurate information; one account per person</li>
                <li>You are responsible for all activity and account security</li>
                <li>We may suspend or terminate accounts that violate these Terms</li>
              </ul>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">Content guidelines</h3>
              <p className="mt-1">You agree not to post content that:</p>
              <ul className="mt-1 list-inside list-disc space-y-0.5">
                <li>Violates laws or others&apos; rights</li>
                <li>Contains hate speech, harassment, threats, or is pornographic/violent</li>
                <li>Promotes illegal activities, spam, or misleading information</li>
              </ul>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">Prohibited activities</h3>
              <p className="mt-1">No illegal use, unauthorized access, impersonation, or automated scraping.</p>
            </div>
            <p>We may modify these Terms at any time. Continued use constitutes acceptance. Governing law: India.</p>
            <a
              href={TERMS_FULL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex font-semibold text-taatom-link hover:underline"
            >
              Read full Terms at taatom.com →
            </a>
          </div>
          <div className="sticky bottom-0 border-t border-slate-200/80 bg-white px-5 py-4 dark:bg-zinc-900">
            <Button onClick={onClose} className="h-11 w-full rounded-xl font-semibold text-on-primary">
              Close
            </Button>
          </div>
        </motion.div>
    </motion.div>
  );
}
