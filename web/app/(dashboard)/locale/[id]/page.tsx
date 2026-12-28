import { notFound } from "next/navigation";
import { getPublicLocale } from "../../../../lib/server-locale";
import LocaleDetail from "./locale-detail";

export default async function LocaleDetailPage({ params }: { params: { id: string } }) {
  const { locale, notFound: missing } = await getPublicLocale(params.id);
  if (missing) notFound();
  return <LocaleDetail initialLocale={locale} />;
}
