/**
 * Static content for the combined sign-in / sign-up experience.
 *
 * Place photos live in /public/auth/places. All six are CC0 on Wikimedia Commons
 * (no attribution required):
 *  - neuschwanstein.jpg  File:Neuschwanstein Castle 2024-02.jpg
 *  - skogafoss.jpg       File:Skogafoss (Adam Jang)
 *  - jokulsarlon.jpg     File:Jökulsárlón glaciers (Unsplash).jpg
 *  - kirkjufell.jpg      File:Kirkjufell mountain (Unsplash).jpg
 *  - fushimi-inari.jpg   File:Fushimiinari-taisha (Saigen Jiro)
 *  - tal-barahi.jpg      File:Taal Barahi Temple - Pokhara - 02.jpg
 */

export type ShowcasePlace = {
  id: string;
  src: string;
  name: string;
  country: string;
  traveller: string;
  likes: string;
};

export const SHOWCASE_PLACES: ShowcasePlace[] = [
  { id: "kirkjufell", src: "/auth/places/kirkjufell.jpg", name: "Kirkjufell", country: "Iceland", traveller: "Aria M.", likes: "2.4k" },
  { id: "fushimi", src: "/auth/places/fushimi-inari.jpg", name: "Fushimi Inari", country: "Japan", traveller: "Ren K.", likes: "1.9k" },
  { id: "neuschwanstein", src: "/auth/places/neuschwanstein.jpg", name: "Neuschwanstein", country: "Germany", traveller: "Lena B.", likes: "3.1k" },
  { id: "tal-barahi", src: "/auth/places/tal-barahi.jpg", name: "Tal Barahi", country: "Nepal", traveller: "Arjun S.", likes: "864" },
  { id: "skogafoss", src: "/auth/places/skogafoss.jpg", name: "Skógafoss", country: "Iceland", traveller: "Maya R.", likes: "1.2k" },
  { id: "jokulsarlon", src: "/auth/places/jokulsarlon.jpg", name: "Jökulsárlón", country: "Iceland", traveller: "Noah P.", likes: "2.7k" },
];

/** Travel-themed preset avatars, drawn as SVG and uploaded as PNG when picked. */
export type PresetAvatar = { id: string; label: string; from: string; to: string; glyph: string };

const W = 'fill="#fff"';
export const PRESET_AVATARS: PresetAvatar[] = [
  {
    id: "peaks",
    label: "Peaks",
    from: "#1C73B4",
    to: "#50C878",
    glyph: `<path ${W} fill-opacity=".95" d="M40 188 L102 92 L134 140 L160 108 L216 188 Z"/><path fill="#0f4a7a" fill-opacity=".35" d="M102 92 L120 120 L108 116 L98 124 L90 112 Z"/><circle ${W} fill-opacity=".9" cx="182" cy="72" r="16"/>`,
  },
  {
    id: "ocean",
    label: "Ocean",
    from: "#0E4F86",
    to: "#38BDF8",
    glyph: `<path fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" d="M44 120 q21 -20 42 0 t42 0 t42 0 t42 0"/><path fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="12" stroke-linecap="round" d="M44 160 q21 -20 42 0 t42 0 t42 0 t42 0"/><circle ${W} cx="128" cy="72" r="18"/>`,
  },
  {
    id: "compass",
    label: "Compass",
    from: "#134E4A",
    to: "#2BA39A",
    glyph: `<circle fill="none" stroke="#fff" stroke-width="10" cx="128" cy="128" r="70"/><path ${W} d="M128 74 L144 128 L128 182 L112 128 Z"/><path fill="#134E4A" fill-opacity=".55" d="M128 128 L144 128 L128 182 Z"/><circle ${W} cx="128" cy="128" r="8"/>`,
  },
  {
    id: "sunset",
    label: "Sunset",
    from: "#F59E0B",
    to: "#EC4899",
    glyph: `<circle ${W} fill-opacity=".95" cx="128" cy="140" r="46"/><rect fill="#EC4899" x="60" y="146" width="136" height="60"/><path fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" d="M70 160 H186 M90 182 H166"/>`,
  },
  {
    id: "aurora",
    label: "Aurora",
    from: "#1E1B4B",
    to: "#10B981",
    glyph: `<path fill="none" stroke="#6EE7B7" stroke-width="14" stroke-linecap="round" d="M48 110 C 88 60, 128 150, 208 84"/><path fill="none" stroke="#A7F3D0" stroke-opacity=".75" stroke-width="10" stroke-linecap="round" d="M48 138 C 98 100, 138 168, 208 118"/><path ${W} fill-opacity=".9" d="M60 196 L100 150 L128 176 L150 156 L196 196 Z"/>`,
  },
  {
    id: "camp",
    label: "Camp",
    from: "#7C2D12",
    to: "#EA580C",
    glyph: `<path ${W} d="M128 70 L200 190 H56 Z"/><path fill="#7C2D12" fill-opacity=".6" d="M128 120 L152 190 H104 Z"/><circle ${W} fill-opacity=".85" cx="190" cy="70" r="6"/><circle ${W} fill-opacity=".7" cx="66" cy="86" r="4"/><circle ${W} fill-opacity=".7" cx="96" cy="56" r="3"/>`,
  },
];

export function presetAvatarSvg(p: PresetAvatar): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.from}"/><stop offset="1" stop-color="${p.to}"/></linearGradient></defs><rect width="256" height="256" fill="url(#g)"/>${p.glyph}</svg>`;
}

export function presetAvatarDataUrl(p: PresetAvatar): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(presetAvatarSvg(p))}`;
}

/** Renders a preset avatar to a 512px PNG file for upload. */
export async function presetAvatarToFile(p: PresetAvatar): Promise<File> {
  const img = new Image();
  img.decoding = "async";
  img.src = presetAvatarDataUrl(p);
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(img, 0, 0, 512, 512);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not render avatar"))), "image/png")
  );
  return new File([blob], `avatar-${p.id}.png`, { type: "image/png" });
}

export const EASE_PREMIUM = [0.76, 0, 0.24, 1] as const;
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? "" : "";
  return (first + last).toUpperCase();
}
