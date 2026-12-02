/** IANA timezone helpers for community events (no heavy date libs). */

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second?: number;
};

/**
 * Curated world cities — always available even when Intl.supportedValuesOf is missing.
 * Includes Lisbon, Bucharest, and other common host cities.
 */
const FALLBACK_TIME_ZONES = [
  'UTC',
  'Pacific/Honolulu',
  'America/Anchorage',
  'America/Los_Angeles',
  'America/Denver',
  'America/Chicago',
  'America/New_York',
  'America/Toronto',
  'America/Mexico_City',
  'America/Bogota',
  'America/Lima',
  'America/Sao_Paulo',
  'America/Argentina/Buenos_Aires',
  'Atlantic/Reykjavik',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Lisbon',
  'Europe/Paris',
  'Europe/Madrid',
  'Europe/Amsterdam',
  'Europe/Brussels',
  'Europe/Berlin',
  'Europe/Rome',
  'Europe/Zurich',
  'Europe/Vienna',
  'Europe/Warsaw',
  'Europe/Prague',
  'Europe/Athens',
  'Europe/Bucharest',
  'Europe/Helsinki',
  'Europe/Stockholm',
  'Europe/Oslo',
  'Europe/Copenhagen',
  'Europe/Istanbul',
  'Europe/Moscow',
  'Europe/Kyiv',
  'Africa/Cairo',
  'Africa/Lagos',
  'Africa/Nairobi',
  'Africa/Johannesburg',
  'Africa/Casablanca',
  'Asia/Dubai',
  'Asia/Riyadh',
  'Asia/Tehran',
  'Asia/Karachi',
  'Asia/Kolkata',
  'Asia/Dhaka',
  'Asia/Kathmandu',
  'Asia/Colombo',
  'Asia/Yangon',
  'Asia/Bangkok',
  'Asia/Jakarta',
  'Asia/Singapore',
  'Asia/Kuala_Lumpur',
  'Asia/Manila',
  'Asia/Hong_Kong',
  'Asia/Shanghai',
  'Asia/Taipei',
  'Asia/Seoul',
  'Asia/Tokyo',
  'Australia/Perth',
  'Australia/Adelaide',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Brisbane',
  'Pacific/Auckland',
  'Pacific/Fiji',
];

/** Country / city / abbr → IANA (search aliases). */
const SEARCH_ALIASES: Record<string, string[]> = {
  romania: ['Europe/Bucharest'],
  bucharest: ['Europe/Bucharest'],
  portugal: ['Europe/Lisbon'],
  lisbon: ['Europe/Lisbon'],
  lisboa: ['Europe/Lisbon'],
  india: ['Asia/Kolkata'],
  kolkata: ['Asia/Kolkata'],
  calcutta: ['Asia/Kolkata'],
  mumbai: ['Asia/Kolkata'],
  delhi: ['Asia/Kolkata'],
  bangladesh: ['Asia/Dhaka'],
  dhaka: ['Asia/Dhaka'],
  pakistan: ['Asia/Karachi'],
  karachi: ['Asia/Karachi'],
  uae: ['Asia/Dubai'],
  dubai: ['Asia/Dubai'],
  saudi: ['Asia/Riyadh'],
  riyadh: ['Asia/Riyadh'],
  uk: ['Europe/London'],
  britain: ['Europe/London'],
  england: ['Europe/London'],
  london: ['Europe/London'],
  ireland: ['Europe/Dublin'],
  dublin: ['Europe/Dublin'],
  spain: ['Europe/Madrid'],
  madrid: ['Europe/Madrid'],
  france: ['Europe/Paris'],
  paris: ['Europe/Paris'],
  germany: ['Europe/Berlin'],
  berlin: ['Europe/Berlin'],
  italy: ['Europe/Rome'],
  rome: ['Europe/Rome'],
  netherlands: ['Europe/Amsterdam'],
  amsterdam: ['Europe/Amsterdam'],
  switzerland: ['Europe/Zurich'],
  zurich: ['Europe/Zurich'],
  poland: ['Europe/Warsaw'],
  warsaw: ['Europe/Warsaw'],
  greece: ['Europe/Athens'],
  athens: ['Europe/Athens'],
  turkey: ['Europe/Istanbul'],
  istanbul: ['Europe/Istanbul'],
  russia: ['Europe/Moscow'],
  moscow: ['Europe/Moscow'],
  ukraine: ['Europe/Kyiv'],
  kyiv: ['Europe/Kyiv'],
  kiev: ['Europe/Kyiv'],
  egypt: ['Africa/Cairo'],
  cairo: ['Africa/Cairo'],
  nigeria: ['Africa/Lagos'],
  lagos: ['Africa/Lagos'],
  kenya: ['Africa/Nairobi'],
  nairobi: ['Africa/Nairobi'],
  'south africa': ['Africa/Johannesburg'],
  johannesburg: ['Africa/Johannesburg'],
  morocco: ['Africa/Casablanca'],
  casablanca: ['Africa/Casablanca'],
  japan: ['Asia/Tokyo'],
  tokyo: ['Asia/Tokyo'],
  korea: ['Asia/Seoul'],
  seoul: ['Asia/Seoul'],
  china: ['Asia/Shanghai'],
  shanghai: ['Asia/Shanghai'],
  beijing: ['Asia/Shanghai'],
  'hong kong': ['Asia/Hong_Kong'],
  singapore: ['Asia/Singapore'],
  malaysia: ['Asia/Kuala_Lumpur'],
  thailand: ['Asia/Bangkok'],
  bangkok: ['Asia/Bangkok'],
  indonesia: ['Asia/Jakarta'],
  jakarta: ['Asia/Jakarta'],
  philippines: ['Asia/Manila'],
  manila: ['Asia/Manila'],
  vietnam: ['Asia/Ho_Chi_Minh'],
  saigon: ['Asia/Ho_Chi_Minh'],
  nepal: ['Asia/Kathmandu'],
  kathmandu: ['Asia/Kathmandu'],
  'sri lanka': ['Asia/Colombo'],
  colombo: ['Asia/Colombo'],
  australia: ['Australia/Sydney', 'Australia/Melbourne', 'Australia/Perth', 'Australia/Brisbane'],
  sydney: ['Australia/Sydney'],
  melbourne: ['Australia/Melbourne'],
  perth: ['Australia/Perth'],
  brisbane: ['Australia/Brisbane'],
  'new zealand': ['Pacific/Auckland'],
  auckland: ['Pacific/Auckland'],
  brazil: ['America/Sao_Paulo'],
  'sao paulo': ['America/Sao_Paulo'],
  argentina: ['America/Argentina/Buenos_Aires'],
  'buenos aires': ['America/Argentina/Buenos_Aires'],
  mexico: ['America/Mexico_City'],
  canada: ['America/Toronto', 'America/Vancouver'],
  toronto: ['America/Toronto'],
  vancouver: ['America/Vancouver'],
  usa: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'],
  us: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'],
  'new york': ['America/New_York'],
  nyc: ['America/New_York'],
  chicago: ['America/Chicago'],
  denver: ['America/Denver'],
  'los angeles': ['America/Los_Angeles'],
  la: ['America/Los_Angeles'],
  'san francisco': ['America/Los_Angeles'],
  pst: ['America/Los_Angeles'],
  est: ['America/New_York'],
  cst: ['America/Chicago'],
  ist: ['Asia/Kolkata'],
  gmt: ['Europe/London', 'UTC'],
  utc: ['UTC'],
};

const ABBREV_HINTS: Record<string, string> = {
  'Asia/Kolkata': 'IST',
  'Asia/Calcutta': 'IST',
  'Asia/Karachi': 'PKT',
  'Asia/Dhaka': 'BST',
  'Asia/Dubai': 'GST',
  'Asia/Tokyo': 'JST',
  'Asia/Seoul': 'KST',
  'Asia/Shanghai': 'CST',
  'Asia/Hong_Kong': 'HKT',
  'Asia/Singapore': 'SGT',
  'Asia/Bangkok': 'ICT',
  'Europe/London': 'GMT/BST',
  'Europe/Lisbon': 'WET/WEST',
  'Europe/Paris': 'CET/CEST',
  'Europe/Berlin': 'CET/CEST',
  'Europe/Bucharest': 'EET/EEST',
  'Europe/Moscow': 'MSK',
  'America/New_York': 'ET',
  'America/Chicago': 'CT',
  'America/Denver': 'MT',
  'America/Los_Angeles': 'PT',
  'Australia/Sydney': 'AEST/AEDT',
  UTC: 'UTC',
};

let cachedZones: string[] | null = null;

const TIME_ZONE_ALIASES: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Europe/Kiev': 'Europe/Kyiv',
};

function canonicalizeTimeZone(tz: string): string {
  return TIME_ZONE_ALIASES[tz] || tz;
}

function getDeviceUtcOffsetMinutes(at: Date = new Date()): number {
  return -at.getTimezoneOffset();
}

function zoneOffsetMinutes(timeZone: string, at: Date = new Date()): number | null {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const bag: Record<string, string> = {};
    for (const part of dtf.formatToParts(at)) {
      if (part.type !== 'literal') bag[part.type] = part.value;
    }
    const asUtc = Date.UTC(
      Number(bag.year),
      Number(bag.month) - 1,
      Number(bag.day),
      Number(bag.hour),
      Number(bag.minute),
      Number(bag.second || '0')
    );
    return Math.round((asUtc - at.getTime()) / 60000);
  } catch {
    return null;
  }
}

export function formatUtcOffsetMinutes(mins: number): string {
  const sign = mins >= 0 ? '+' : '-';
  const abs = Math.abs(mins);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m ? `UTC${sign}${h}:${String(m).padStart(2, '0')}` : `UTC${sign}${h}`;
}

export function getDeviceTimeZone(): string {
  const offsetMin = getDeviceUtcOffsetMinutes();
  try {
    const fromIntl = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (fromIntl && isValidTimeZone(fromIntl)) {
      const canonical = canonicalizeTimeZone(fromIntl);
      const zoneOff = zoneOffsetMinutes(canonical);
      if (!(fromIntl === 'UTC' && offsetMin !== 0)) {
        if (zoneOff == null || zoneOff === offsetMin) return canonical;
      }
    }
  } catch {
    /* fall through */
  }

  let best: string | null = null;
  for (const id of FALLBACK_TIME_ZONES) {
    const off = zoneOffsetMinutes(id);
    if (off === offsetMin) {
      if (!best || !id.startsWith('Etc/')) best = id;
      if (!id.startsWith('Etc/') && id.includes('/')) return id;
    }
  }
  return best || 'UTC';
}

export function listTimeZones(): string[] {
  if (cachedZones) return cachedZones;
  const set = new Set<string>(FALLBACK_TIME_ZONES);
  try {
    const intlWithZones = Intl as typeof Intl & {
      supportedValuesOf?: (key: string) => string[];
    };
    const supported = intlWithZones.supportedValuesOf?.('timeZone');
    if (Array.isArray(supported) && supported.length) {
      for (const id of supported) set.add(id);
    }
  } catch {
    /* ignore */
  }
  // Ensure alias targets exist for search
  for (const ids of Object.values(SEARCH_ALIASES)) {
    for (const id of ids) set.add(id);
  }
  cachedZones = Array.from(set).sort((a, b) => a.localeCompare(b));
  return cachedZones;
}

export function isValidTimeZone(tz?: string | null): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimeZone(tz?: string | null): string {
  if (isValidTimeZone(tz)) return canonicalizeTimeZone(String(tz));
  return getDeviceTimeZone();
}

export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: normalizeTimeZone(timeZone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const bag: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== 'literal') bag[part.type] = part.value;
  }
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour: Number(bag.hour),
    minute: Number(bag.minute),
    second: Number(bag.second || '0'),
  };
}

/** Interpret wall-clock parts in `timeZone` as a UTC instant. */
export function zonedWallTimeToUtc(parts: ZonedParts, timeZone: string): Date {
  const tz = normalizeTimeZone(timeZone);
  const intended = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second ?? 0
  );
  let utc = intended;
  for (let i = 0; i < 3; i += 1) {
    const asZone = getZonedParts(new Date(utc), tz);
    const asZoneAsUtc = Date.UTC(
      asZone.year,
      asZone.month - 1,
      asZone.day,
      asZone.hour,
      asZone.minute,
      asZone.second ?? 0
    );
    utc += intended - asZoneAsUtc;
  }
  return new Date(utc);
}

export function utcToPickerDate(utc: Date | string, timeZone: string): Date {
  const d = typeof utc === 'string' ? new Date(utc) : utc;
  if (!d || Number.isNaN(d.getTime())) return new Date();
  const p = getZonedParts(d, timeZone);
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second ?? 0, 0);
}

export function pickerDateToUtc(pickerDate: Date, timeZone: string): Date {
  return zonedWallTimeToUtc(
    {
      year: pickerDate.getFullYear(),
      month: pickerDate.getMonth() + 1,
      day: pickerDate.getDate(),
      hour: pickerDate.getHours(),
      minute: pickerDate.getMinutes(),
      second: 0,
    },
    timeZone
  );
}

/**
 * Prefer known abbreviations; never show a misleading bare "GMT"/"UTC"
 * for zones that are not actually UTC.
 */
export function getTimeZoneShortName(timeZone: string, at: Date = new Date()): string {
  const tz = normalizeTimeZone(timeZone);
  if (ABBREV_HINTS[tz]) return ABBREV_HINTS[tz];
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'short',
    }).formatToParts(at);
    const raw = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    if (raw && raw !== 'GMT' && raw !== 'UTC') return raw;
  } catch {
    /* ignore */
  }
  const off = zoneOffsetMinutes(tz, at);
  return off == null ? tz : formatUtcOffsetMinutes(off).replace('UTC', '');
}

/** Always compute a real UTC±offset (RN Intl often wrongly returns "UTC"/"GMT"). */
export function getTimeZoneOffsetLabel(timeZone: string, at: Date = new Date()): string {
  const tz = normalizeTimeZone(timeZone);
  const off = zoneOffsetMinutes(tz, at);
  if (off != null) return formatUtcOffsetMinutes(off);
  return 'UTC+0';
}

export function formatEventDateTime(
  value: string | Date | null | undefined,
  timeZone?: string | null,
  opts?: { includeZone?: boolean; dateStyle?: 'full' | 'medium' }
): string {
  if (!value) return '';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (!d || Number.isNaN(d.getTime())) return '';
  const tz = normalizeTimeZone(timeZone);
  const dateStyle = opts?.dateStyle || 'medium';
  const base = d.toLocaleString(undefined, {
    timeZone: tz,
    weekday: dateStyle === 'full' ? 'long' : 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  if (opts?.includeZone === false) return base;
  const short = getTimeZoneShortName(tz, d);
  const offset = getTimeZoneOffsetLabel(tz, d);
  return `${base} · ${short} (${offset})`;
}

export function formatEventTimeOnly(
  value: string | Date | null | undefined,
  timeZone?: string | null
): string {
  if (!value) return '';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (!d || Number.isNaN(d.getTime())) return '';
  const tz = normalizeTimeZone(timeZone);
  const clock = d.toLocaleString(undefined, {
    timeZone: tz,
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${clock} ${getTimeZoneShortName(tz, d)}`;
}

export function timeZoneCityLabel(tz: string): string {
  const leaf = tz.split('/').pop() || tz;
  return leaf.replace(/_/g, ' ');
}

export function timeZoneRegion(tz: string): string {
  const slash = tz.indexOf('/');
  return slash > 0 ? tz.slice(0, slash) : 'Other';
}

export type TimeZoneOption = {
  id: string;
  label: string;
  region: string;
  offset: string;
  short: string;
  search: string;
};

const optionCache = new Map<string, TimeZoneOption>();

export function buildTimeZoneOption(id: string, at: Date = new Date()): TimeZoneOption {
  const key = `${id}@${Math.floor(at.getTime() / 3600000)}`;
  const cached = optionCache.get(key);
  if (cached) return cached;
  const short = getTimeZoneShortName(id, at);
  const offset = getTimeZoneOffsetLabel(id, at);
  const city = timeZoneCityLabel(id);
  const region = timeZoneRegion(id);
  const option: TimeZoneOption = {
    id,
    label: city,
    region,
    offset,
    short,
    search: `${id} ${city} ${region} ${short} ${offset}`.toLowerCase(),
  };
  optionCache.set(key, option);
  return option;
}

export function getPopularTimeZones(): string[] {
  return [...FALLBACK_TIME_ZONES];
}

export function buildTimeZoneOptions(
  at: Date = new Date(),
  ids: string[] = getPopularTimeZones()
): TimeZoneOption[] {
  return ids.map((id) => buildTimeZoneOption(id, at));
}

export function searchTimeZoneOptions(
  query: string,
  at: Date = new Date(),
  limit = 60
): TimeZoneOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return buildTimeZoneOptions(at, getPopularTimeZones());

  const matched = new Set<string>();

  // Alias hits — prefer startsWith so a single letter doesn't match half the map.
  for (const [alias, ids] of Object.entries(SEARCH_ALIASES)) {
    const hit =
      alias === q ||
      alias.startsWith(q) ||
      (q.length >= 3 && (alias.includes(q) || q.includes(alias)));
    if (!hit) continue;
    for (const id of ids) matched.add(id);
  }

  // Prefer curated list first (fast), then full IANA if still short.
  const pools = [getPopularTimeZones(), listTimeZones()];
  for (const pool of pools) {
    for (const id of pool) {
      if (matched.size >= limit) break;
      const city = timeZoneCityLabel(id).toLowerCase();
      const idLower = id.toLowerCase();
      if (q.length <= 2) {
        if (city.startsWith(q) || idLower.split('/').pop()?.startsWith(q)) matched.add(id);
      } else if (idLower.includes(q) || city.includes(q)) {
        matched.add(id);
      }
    }
    if (matched.size >= Math.min(12, limit)) break;
  }

  return Array.from(matched)
    .slice(0, limit)
    .filter((id) => isValidTimeZone(id))
    .map((id) => buildTimeZoneOption(id, at));
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function datetimeLocalToUtc(local: string, timeZone: string): Date {
  const [datePart, timePart = '00:00'] = String(local || '').split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  return zonedWallTimeToUtc(
    {
      year: y,
      month: m,
      day: d,
      hour: hh || 0,
      minute: mm || 0,
      second: 0,
    },
    timeZone
  );
}

export function utcToDatetimeLocal(utc: string | Date, timeZone: string): string {
  const d = typeof utc === 'string' ? new Date(utc) : utc;
  if (!d || Number.isNaN(d.getTime())) return '';
  const p = getZonedParts(d, timeZone);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}
