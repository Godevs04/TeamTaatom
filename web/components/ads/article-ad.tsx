import { getAdSenseArticleSlot } from "@/lib/adsense";
import { AdSenseUnit } from "./adsense-unit";

/**
 * Mid-article AdSense unit. Renders nothing unless NEXT_PUBLIC_ADSENSE_ARTICLE_SLOT
 * is configured, so articles never show an empty ad box.
 */
export function ArticleAd() {
  const slot = getAdSenseArticleSlot();
  if (!slot) return null;

  return (
    <aside aria-label="Advertisement" className="space-y-1">
      <p className="text-center text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-zinc-500">
        Advertisement
      </p>
      <AdSenseUnit slot={slot} format="fluid" layout="in-article" />
    </aside>
  );
}
