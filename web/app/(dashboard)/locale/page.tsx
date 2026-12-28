import Link from "next/link";
import { API_V1_ABS } from "../../../lib/constants";
import LocaleDirectory from "./locale-directory";

type Destination = {
  _id: string;
  name: string;
  city?: string;
  countryCode?: string;
};

async function getDestinations(): Promise<Destination[]> {
  try {
    const res = await fetch(`${API_V1_ABS}/locales?limit=20`, {
      headers: { Accept: "application/json" },
      next: { revalidate: 600 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { locales?: Destination[] };
    return Array.isArray(data.locales)
      ? data.locales.filter((item) => item && typeof item._id === "string" && item.name)
      : [];
  } catch {
    return [];
  }
}

export default async function LocalePage() {
  const destinations = await getDestinations();

  return (
    <>
      <LocaleDirectory />
      {destinations.length > 0 ? (
        <nav
          aria-labelledby="destination-directory-heading"
          className="mx-auto mt-6 w-full max-w-3xl rounded-2xl border border-slate-200 bg-white/95 p-5 dark:border-zinc-800 dark:bg-zinc-900/95"
        >
          <h2
            id="destination-directory-heading"
            className="text-lg font-bold text-slate-900 dark:text-zinc-50"
          >
            Destination directory
          </h2>
          <ul className="mt-3 grid gap-x-5 gap-y-2 sm:grid-cols-2">
            {destinations.map((destination) => (
              <li key={destination._id}>
                <Link
                  href={`/locale/${encodeURIComponent(destination._id)}`}
                  className="text-sm text-sky-700 hover:underline dark:text-sky-300"
                >
                  {destination.name}
                  {destination.city && destination.city !== destination.name
                    ? `, ${destination.city}`
                    : ""}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </>
  );
}
