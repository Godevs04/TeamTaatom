import Link from "next/link";
import { createMetadata } from "@/lib/seo";
import { ArticleSection, PublicArticleShell } from "@/components/content/public-article-shell";

export const metadata = createMetadata({
  title: "Travel Journal App Features",
  description: "Explore Taatom's travel journal features, including Journeys, TripScore, Connect communities, Navigate, Shorts, and privacy controls for sharing your trips.",
  path: "/features",
});

const linkClass = "font-medium text-sky-700 hover:underline dark:text-sky-300";

export default function FeaturesPage() {
  return (
    <PublicArticleShell
      eyebrow="Features"
      title="What Taatom does, and why it works the way it does"
      description="Taatom is built for travelers who want a journal, not just an album. Here is how each part of the product fits together and the thinking behind it."
      metaLine="Last updated 2026-05-30 · By the Taatom team"
    >
      <ArticleSection heading="Journeys: trips that read like a story">
        <p>
          A camera roll records everything and explains nothing. Journeys exist to fix that. You group the posts you
          make during a trip into one narrative, put them in the order you lived them, and add a short introduction so
          anyone opening the journey understands the route before they read a single caption. The result reads more
          like a small book than a stream of thumbnails.
        </p>
        <p>
          Each post inside a journey carries its own place, photos, caption, and optional music, so a day in a market
          town can sit next to a night on a ferry without losing what made each one different. You can keep adding to a
          journey while you travel or assemble it afterward from the posts you already made. Public journeys can be
          shared as links, which means a friend without the app can still follow along in a browser.
        </p>
      </ArticleSection>

      <ArticleSection heading="TripScore: a personal atlas, not a leaderboard">
        <p>
          TripScore is the map side of your journal. It is built from places you have actually documented on Taatom,
          not from empty check-ins, which keeps it honest: a pin on the map corresponds to a moment you chose to
          record. Over time it shows how your travel is spread across countries and continents, and where the gaps are.
        </p>
        <p>
          We think its best use is private reflection. Noticing that you have photographed a city a dozen times but never
          written about it, or that a whole region is still blank, is more useful than comparing totals with strangers.
          If you would like a deeper walkthrough, our guide to{" "}
          <Link href="/guides/understanding-tripscore" className={linkClass}>
            understanding TripScore
          </Link>{" "}
          covers how places accumulate and how to share the public side of your map responsibly.
        </p>
      </ArticleSection>

      <ArticleSection heading="Connect: a home for themes and communities">
        <p>
          A personal profile is a timeline of you. A Connect page is a home base for something that outlasts a single
          trip: a city guide, a trekking series, a family travel club, or a creator&apos;s curated notes. People follow
          the page for its theme rather than for one person&apos;s casual posts, and group chat gives members a place to
          ask questions without cluttering the main feed.
        </p>
        <p>
          Pages can also offer subscriptions for members who want deeper or more regular content. Subscriptions are a
          direct relationship between a page and its members, and they are separate from the platform&apos;s creator
          monetization program, which is based on eligible video performance and its own rules. Keeping the two
          distinct in your planning avoids a lot of confusion. Our{" "}
          <Link href="/guides/connect-pages-for-travel-communities" className={linkClass}>
            Connect guide
          </Link>{" "}
          goes into moderation habits and how to keep a page useful.
        </p>
      </ArticleSection>

      <ArticleSection heading="Navigate: route support for trips you take with others">
        <p>
          Navigate helps you plan and move through a trip with people you trust. It supports route sessions so that
          friends or family can see where you are heading while you travel, and it is designed as a short-lived tool
          rather than an always-on broadcast. You start a session for a specific outing, and you end it when you are
          done.
        </p>
        <p>
          That framing is deliberate. Live location is powerful and sensitive, so we treat it as something you share
          with a small circle for a limited time. Before using it on a hike or a late-night walk, read our guide to{" "}
          <Link href="/guides/navigate-safer-trip-sessions" className={linkClass}>
            planning safer trips with Navigate
          </Link>
          , which covers choosing who can see a session and what to do if plans change.
        </p>
      </ArticleSection>

      <ArticleSection heading="Shorts and videos: short, place-aware clips">
        <p>
          Not every moment fits a still photo. Shorts are quick vertical clips for the things that need motion: a tram
          rounding a corner, waves on a breakwater, a street musician in the evening. Because they live next to the
          rest of your journal, they can carry the same place and caption context as a photo post instead of floating
          free of the trip.
        </p>
        <p>
          Longer videos have their own home for travelers who want to tell a fuller story. A few habits help clips
          travel well: open on the interesting part, keep audio clear, and say where you are in the caption. Our guide
          to{" "}
          <Link href="/guides/taatom-shorts-that-travel-well" className={linkClass}>
            making Shorts travelers actually watch
          </Link>{" "}
          goes through those habits in practical detail.
        </p>
      </ArticleSection>

      <ArticleSection heading="Privacy controls: you decide who sees what">
        <p>
          Travel content often carries more information than it appears to. A photo can reveal where you are staying, how
          long you will be away, or who you are with. Taatom lets you set visibility on each post as public, followers
          only, or private, and you can change that choice later. We encourage a simple habit: decide before you publish,
          and when in doubt, share after you have left a place rather than while you are still there.
        </p>
        <p>
          Other controls help you manage who can interact with you and what appears around your content, and our{" "}
          <Link href="/community-guidelines" className={linkClass}>
            community guidelines
          </Link>{" "}
          set expectations for respectful behavior. For a fuller explanation of location and photo privacy, see the
          guide on{" "}
          <Link href="/guides/privacy-and-location-sharing" className={linkClass}>
            travel photo privacy and location sharing
          </Link>
          . Our{" "}
          <Link href="/child-safety" className={linkClass}>
            child safety
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className={linkClass}>
            privacy policy
          </Link>{" "}
          pages describe how we protect younger travelers and handle your data.
        </p>
      </ArticleSection>

      <ArticleSection heading="Where to go next">
        <p>
          If you are new, the quickest way to understand Taatom is to read a guide and then try documenting one afternoon
          in your own city. Browse our{" "}
          <Link href="/guides" className={linkClass}>
            travel guides
          </Link>{" "}
          for step-by-step help, read the{" "}
          <Link href="/blog" className={linkClass}>
            blog
          </Link>{" "}
          for the thinking behind the product, or{" "}
          <Link href="/download" className={linkClass}>
            download the app
          </Link>{" "}
          to start your first journal. Questions are always welcome through our{" "}
          <Link href="/help" className={linkClass}>
            help center
          </Link>
          .
        </p>
      </ArticleSection>
    </PublicArticleShell>
  );
}
