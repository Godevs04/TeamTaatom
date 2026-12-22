#!/usr/bin/env node
/**
 * Guards against "invisible text" regressions (pale text on light surfaces).
 *
 * Flags light-mode text classes that fail WCAG AA on white / pale tints:
 *   text-slate|zinc|gray-300|400, text-emerald|green|sky|amber|rose|... -100..400,
 *   and opacity-based fades on text — unless the class is dark:-prefixed.
 *
 * Intentional uses (text on dark photos / dark-only screens) go in ALLOW below or
 * can be marked with a trailing `// contrast-ok` comment on the same line.
 *
 * Run: npm run check:contrast
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const DIRS = ["app", "components"];

// Files that render on dark surfaces by design.
const ALLOW = [
  "components/create/image-crop-modal.tsx",
  "app/(dashboard)/shorts/page.tsx",
  "app/(dashboard)/connect/event/[eventId]/quiz/page.tsx", // root surface is forced dark (bg-[#071A18]); guarded below
  "components/layout/site-footer.tsx",
  "components/shorts/",
  "components/watch/watch-player.tsx",
  "components/landing/",
  "components/connect/event/winner-showcase-card.tsx",
  "components/connect/event/quiz-banner-ads.tsx",
  "components/locale/locale-card.tsx",
  "components/auth/experience/showcase-panel.tsx",
];

const BAD = [
  /(?<![:\w-])text-(slate|zinc|gray|neutral|stone)-(300|400)(?![\w-])/,
  /(?<![:\w-])text-(emerald|green|teal|sky|amber|rose|red|violet|purple|cyan|lime|yellow|orange)-(100|200|300|400)(?![\w-])/,
  /(?<![:\w-])placeholder:text-(slate|zinc|gray)-(300|400)(?![\w-])/,
];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (name === "node_modules" || name === ".next") continue;
      yield* walk(p);
    } else if (/\.(tsx|jsx)$/.test(name)) yield p;
  }
}

let problems = 0;

// Allow-listed files are "dark by design" (white text everywhere). That is only true if their
// surfaces really are dark in light mode too — a `bg-white … dark:bg-zinc-950` root flips to a
// white card in light theme and makes every `text-white` child invisible (the quiz-screen bug).
function* allowedFiles() {
  for (const d of DIRS) for (const f of walk(join(ROOT, d))) {
    const rel = relative(ROOT, f);
    if (ALLOW.some((a) => rel.startsWith(a) || rel === a)) yield [rel, f];
  }
}
for (const [rel, file] of allowedFiles()) {
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, i, all) => {
      if (line.includes("contrast-ok") || (all[i - 1] || "").includes("contrast-ok")) return;
      if (/(?<![:\w-])text-(slate|zinc|gray|neutral)-(500|600|700|800|900)(?![\w-])/.test(line)) return; // light surface with dark text: fine
      if (/(?<![:\w-])bg-(white|slate-50|slate-100|zinc-50|zinc-100)(?![\w/-])/.test(line) && /dark:bg-/.test(line)) {
        problems++;
        console.log(`${rel}:${i + 1}: dark-by-design file has a theme-switching light surface: ${line.trim().slice(0, 120)}`);
      }
    });
}

for (const d of DIRS) {
  for (const file of walk(join(ROOT, d))) {
    const rel = relative(ROOT, file);
    if (ALLOW.some((a) => rel.startsWith(a) || rel === a)) continue;
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (line.includes("contrast-ok")) return;
        // Decorative only: icons (sized svg) and "·" / "✉" separators.
        if (/className="[^"]*\b(h|size)-[\d.\[]+[^"]*\bw-[\d.\[]/.test(line)) return;
        if (/>\s*[·✉]\s*</.test(line)) return;
        // Pale text is fine when the same element sits on an explicitly dark surface.
        if (/bg-(slate|zinc|neutral)-(800|900|950)|bg-black|bg-\[#0/.test(line) && !/dark:/.test(line)) return;
        if (BAD.some((re) => re.test(line))) {
          problems++;
          console.log(`${rel}:${i + 1}: ${line.trim().slice(0, 140)}`);
        }
      });
  }
}
if (problems) {
  console.error(`\n${problems} low-contrast text class(es). Use slate-500+ on light surfaces, or add \`// contrast-ok\`.`);
  process.exit(1);
}
console.log("contrast check passed");
