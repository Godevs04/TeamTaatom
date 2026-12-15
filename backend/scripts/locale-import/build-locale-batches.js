#!/usr/bin/env node
/**
 * Build A–Z import CSVs from Wikidata places (fetch-wikidata-locales.js) + existing curated rows.
 *
 * Usage (from backend/):
 *   node scripts/locale-import/build-locale-batches.js
 * Output:
 *   Tool/Godevs/locale/templates/v2/locale-import-<A..Z>.csv
 *   Tool/Godevs/locale/templates/v2/_meta/locale-meta-<A..Z>.json   (source_id → Wikidata/Commons refs for images)
 *   Tool/Godevs/locale/templates/v2/SUMMARY.md
 */
const fs = require('fs');
const path = require('path');
const { CACHE_ROOT } = require('./wiki-client');
const { BY_CODE, letterOf } = require('./country-quotas');
const { HEADERS, TEMPLATES, toCsv, loadExistingRows } = require('./existing-rows');
const { mapSpotTypes, CANONICAL } = require('./spot-type-map');

const PLACES = path.join(CACHE_ROOT, 'wikidata-places.json');
const OUT_DIR = path.join(TEMPLATES, 'v2');
const META_DIR = path.join(OUT_DIR, '_meta');

// ── text helpers ────────────────────────────────────────────────────────────
function fold(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}
function normName(s) {
  return fold(s)
    .replace(/\(.*?\)/g, ' ')
    .replace(/\b(the|of|de|la|le|del|di|st|saint|san|santa|sankt)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
function slug(s, max = 12) {
  const words = fold(s)
    .replace(/\b(region|province|prefecture|state|governorate|oblast|county|department|district|municipality|autonomous|community|of|the|krai|voivodeship|canton|republic)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .toUpperCase();
  return (words.replace(/\s+/g, '').slice(0, max) || 'MISC');
}
function stripParens(s) {
  let prev;
  let out = s;
  do {
    prev = out;
    out = out.replace(/\s*\([^()]*\)/g, '').replace(/\s*\[[^[\]]*\]/g, '');
  } while (out !== prev);
  return out;
}
function cleanDescription(extract, fallback) {
  let t = String(extract || '').replace(/\s+/g, ' ').trim();
  if (t) {
    t = stripParens(t)
      .replace(/\s+([,.;:])/g, '$1')
      .replace(/,\s*,/g, ',')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const sentences = t.match(/[^.!?]+(?:[.!?](?=\s|$)|$)/g) || [t];
    let out = '';
    for (const s of sentences) {
      const next = (out ? `${out} ` : '') + s.trim();
      if (out && next.length > 320) break;
      out = next;
      if (out.length >= 140) break;
    }
    if (out.length > 400) out = `${out.slice(0, 397).replace(/\s+\S*$/, '')}…`;
    if (out.length >= 30) return out;
  }
  return fallback;
}
function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
function truncWords(s, n) {
  if (!s || s.length <= n) return s || '';
  return s.slice(0, n).replace(/\s+\S*$/, '').replace(/[,\s-]+$/, '');
}
function haversineKm(a, b, c, d) {
  const R = 6371;
  const dLat = ((c - a) * Math.PI) / 180;
  const dLng = ((d - b) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 + Math.cos((a * Math.PI) / 180) * Math.cos((c * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// ── field derivation ────────────────────────────────────────────────────────
const WALKABLE_GROUPS = new Set(['museum', 'monument', 'religious', 'urban']);
const WALKABLE_CATS = new Set(['Historic District', 'Square', 'Palace', 'City Gate', 'Historic Building', 'Urban Park', 'Garden', 'Tower', 'Skyscraper', 'Observation Tower']);
const ISLAND_CATS = new Set(['Island']);
const FLIGHT_COUNTRIES = new Set(['KI', 'TV', 'NR', 'MH', 'FM', 'PW', 'SB', 'VU', 'WS', 'TO', 'MV', 'SC', 'KM', 'ST', 'CV', 'MU']);
const GROUP_FALLBACK_TYPE = {
  landmark: 'Cultural spots',
  history: 'Historical spots',
  museum: 'Historical spots',
  monument: 'Historical spots',
  religious: 'Religious/spiritual spots',
  park: 'Natural spots',
  wildlife: 'Wildlife spots',
  coast: 'Beach spots',
  mountain: 'Adventure spots',
  water: 'Natural spots',
  nature: 'Natural spots',
  structure: 'Cultural spots',
  urban: 'Cultural spots',
};
const EXTRA_TYPES = {
  Island: ['Beach spots', 'Natural spots'],
  Beach: ['Beach spots'],
  Bay: ['Beach spots', 'Natural spots'],
  Lagoon: ['Beach spots', 'Natural spots'],
  Cape: ['Natural spots'],
  Peninsula: ['Natural spots'],
  Mountain: ['Adventure spots', 'Natural spots'],
  Summit: ['Adventure spots', 'Natural spots'],
  'Mountain Range': ['Adventure spots', 'Natural spots'],
  Volcano: ['Adventure spots', 'Natural spots'],
  Glacier: ['Adventure spots', 'Natural spots'],
  'Mountain Pass': ['Adventure spots', 'Natural spots'],
  'Hiking Trail': ['Adventure spots', 'Natural spots'],
  'National Park': ['Natural spots', 'Wildlife spots'],
  'Nature Reserve': ['Natural spots', 'Wildlife spots'],
  Zoo: ['Wildlife spots'],
  Waterfall: ['Natural spots'],
  Lake: ['Natural spots'],
  Museum: ['Cultural spots'],
  'Art Museum': ['Cultural spots'],
  'World Heritage Site': ['Historical spots'],
  Theatre: ['Cultural spots'],
  Square: ['Cultural spots'],
  Market: ['Cultural spots'],
  Stadium: ['Cultural spots'],
  'Amusement Park': ['Adventure spots'],
  'Theme Park': ['Adventure spots'],
};

function spotTypesFor(p) {
  const set = new Set(EXTRA_TYPES[p.category] || []);
  for (const t of mapSpotTypes({ categoryRaw: p.category })) set.add(t);
  if (!set.size) set.add(GROUP_FALLBACK_TYPE[p.group] || 'Cultural spots');
  return CANONICAL.filter((c) => set.has(c)).slice(0, 3).join('|');
}

function travelInfo(p) {
  if (FLIGHT_COUNTRIES.has(p.country_code)) return 'Flight Required';
  if (ISLAND_CATS.has(p.category)) return 'Public Transport';
  if (WALKABLE_GROUPS.has(p.group) || WALKABLE_CATS.has(p.category)) return 'Walkable';
  return 'Drivable';
}

function cityFor(p, countryName) {
  const adminLabel = p.admin ? p.admin.label : '';
  const bad = new Set([fold(countryName), fold(adminLabel)]);
  const loc = (p.locs || []).find((l) => l.label && !/^Q\d+$/.test(l.label) && !bad.has(fold(l.label)));
  let city = loc ? loc.label : adminLabel || countryName;
  city = city.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  return truncWords(city, 50);
}

function isJunk(p, countryName) {
  if (!p.label || /^Q\d+$/.test(p.label)) return 'no English label';
  if (fold(p.label) === fold(countryName)) return 'same as country';
  if (/\b(\d{3}|placeholder)\b/i.test(p.label) && /\b(museum|park|historic site)\s+\w+\s+\d{3}\b/i.test(p.label)) return 'placeholder';
  if (p.label.length > 120) return 'name too long';
  if (/\b(bank|banks|shoals?|seamount)$/i.test(p.label) && p.group !== 'structure') return 'submerged feature';
  return null;
}

// ── main ────────────────────────────────────────────────────────────────────
function main() {
  if (!fs.existsSync(PLACES)) throw new Error(`Missing ${PLACES} — run fetch-wikidata-locales.js first`);
  const places = JSON.parse(fs.readFileSync(PLACES, 'utf8'));
  // Admin units without an English label come back as raw QIDs — treat as unknown region.
  for (const p of places) if (p.admin && /^Q\d+$/.test(p.admin.label || '')) p.admin = null;
  const existing = loadExistingRows();

  // Index existing rows for dedupe + id collision avoidance.
  const usedIds = new Set(existing.map((r) => r.source_id));
  const existingByCc = {};
  for (const r of existing) {
    (existingByCc[r.country_code] = existingByCc[r.country_code] || []).push({
      n: normName(r.name),
      lat: parseFloat(r.latitude),
      lng: parseFloat(r.longitude),
    });
  }

  const rejects = {};
  const reject = (why) => {
    rejects[why] = (rejects[why] || 0) + 1;
  };

  // Group places per country, keep selection order (already diversity-ordered).
  const perCountry = {};
  for (const p of places) (perCountry[p.country_code] = perCountry[p.country_code] || []).push(p);

  const newRows = [];
  const meta = {};
  const counters = {};
  for (const [cc, list] of Object.entries(perCountry)) {
    const c = BY_CODE[cc];
    if (!c) continue;
    const have = (existingByCc[cc] || []).length;
    const need = Math.max(0, c.quota - have);
    const seenNames = new Set((existingByCc[cc] || []).map((e) => e.n));
    const ex = existingByCc[cc] || [];
    const chosen = [];
    for (const p of list) {
      if (chosen.length >= need) break;
      const junk = isJunk(p, c.name);
      if (junk) {
        reject(junk);
        continue;
      }
      // Wikidata items sometimes carry extra P17 values (e.g. Temple of Debod → Egypt, but it stands in Madrid).
      // Trust the first-level admin unit's ISO 3166-2 prefix when it names a different country.
      const adminCc = p.admin && p.admin.iso2 ? p.admin.iso2.split('-')[0].toUpperCase() : '';
      if (adminCc && adminCc !== cc) {
        reject('admin region belongs to another country');
        continue;
      }
      // Cross-border items (ranges, deserts, rivers deltas, "Himalayas"): keep only when the admin unit confirms the country.
      if ((p.countries || []).length > 1 && adminCc !== cc) {
        reject('multi-country item without confirming admin region');
        continue;
      }
      const n = normName(p.label);
      if (!n || seenNames.has(n)) {
        reject('duplicate name');
        continue;
      }
      // fuzzy: containment + within 2 km of an existing row
      const near = ex.find(
        (e) =>
          Number.isFinite(e.lat) &&
          haversineKm(e.lat, e.lng, p.lat, p.lng) < 2 &&
          e.n.length > 4 &&
          (e.n.includes(n) || n.includes(e.n)),
      );
      if (near) {
        reject('duplicate of existing (near + similar name)');
        continue;
      }
      seenNames.add(n);
      chosen.push(p);
    }

    // Stable ids: group by region slug, number by QID order.
    const byRegion = {};
    for (const p of chosen) {
      const region = p.admin ? p.admin.label : cityFor(p, c.name);
      p._slug = slug(region);
      (byRegion[p._slug] = byRegion[p._slug] || []).push(p);
    }
    for (const [sl, ps] of Object.entries(byRegion)) {
      ps.sort((a, b) => parseInt(a.qid.slice(1), 10) - parseInt(b.qid.slice(1), 10));
      for (const p of ps) {
        let id;
        do {
          const k = `${cc}-${sl}`;
          counters[k] = (counters[k] || 0) + 1;
          id = `${k}-${String(counters[k]).padStart(3, '0')}`;
        } while (usedIds.has(id));
        usedIds.add(id);
        p._id = id;
      }
    }

    for (const p of chosen) {
      const city = cityFor(p, c.name);
      const state = p.admin ? p.admin.label : '';
      const stateCode = p.admin && p.admin.iso2 ? p.admin.iso2.split('-').slice(1).join('-') : '';
      const sub = truncWords(cap(p.wdDescription || ''), 80);
      const fallbackDesc = `${cap(p.wdDescription || p.category.toLowerCase())} in ${city}${state && state !== city ? `, ${state}` : ''}, ${c.name}.`;
      const desc = cleanDescription(p.extract, fallbackDesc);
      const unesco = p.whs || /World Heritage Site/i.test(p.extract || '') ? 'Yes' : /tentative list/i.test(p.extract || '') ? 'Tentative' : 'No';
      const row = {
        source_id: p._id,
        name: p.label.trim(),
        country: c.name,
        country_code: cc,
        state_province: state,
        state_code: stateCode,
        city,
        description: desc,
        spot_types: spotTypesFor(p),
        category_raw: p.category,
        subcategory_raw: sub,
        travel_info: travelInfo(p),
        latitude: p.lat.toFixed(3),
        longitude: p.lng.toFixed(3),
        altitude: p.elev == null ? '' : String(p.elev),
        display_order: '0',
        unesco,
        best_season: c.season,
        image_folder: `images/${p._id}`,
        image_1: '',
        image_2: '',
        image_3: '',
      };
      newRows.push(row);
      meta[p._id] = {
        qid: p.qid,
        wikidata: `https://www.wikidata.org/wiki/${p.qid}`,
        wikipedia: p.article || '',
        sitelinks: p.sitelinks,
        p18: p.images || [],
        commonsCategory: p.commons || '',
      };
    }
  }

  // Merge existing curated rows (unchanged) + new rows, bucket by letter.
  const buckets = {};
  const add = (row, origin) => {
    // Below the Dead Sea shore (~-430 m) = DEM sea depth or GeoNames no-data (-9999) → unknown.
    if (row.altitude !== '' && Number(row.altitude) < -450) row.altitude = '';
    const name = BY_CODE[row.country_code] ? BY_CODE[row.country_code].name : row.country;
    const L = letterOf(name);
    (buckets[L] = buckets[L] || []).push({ row, origin });
  };
  for (const r of existing) {
    const { _batch, ...row } = r;
    add(row, _batch);
  }
  for (const r of newRows) add(r, 'wikidata');

  fs.mkdirSync(META_DIR, { recursive: true });
  const summary = [];
  let total = 0;
  for (const L of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')) {
    const items = (buckets[L] || []).sort(
      (a, b) =>
        a.row.country.localeCompare(b.row.country) ||
        (a.origin === 'wikidata') - (b.origin === 'wikidata') ||
        a.row.source_id.localeCompare(b.row.source_id),
    );
    const file = path.join(OUT_DIR, `locale-import-${L}.csv`);
    if (!items.length) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
      continue;
    }
    fs.writeFileSync(file, toCsv(items.map((i) => i.row), HEADERS));
    const m = {};
    for (const i of items) if (meta[i.row.source_id]) m[i.row.source_id] = meta[i.row.source_id];
    fs.writeFileSync(path.join(META_DIR, `locale-meta-${L}.json`), JSON.stringify(m, null, 1));
    const perC = {};
    for (const i of items) {
      const k = i.row.country;
      perC[k] = perC[k] || { existing: 0, added: 0 };
      if (i.origin === 'wikidata') perC[k].added += 1;
      else perC[k].existing += 1;
    }
    total += items.length;
    summary.push({ L, count: items.length, perC });
  }

  const lines = [
    '# Locale import v2 — A–Z batches',
    '',
    `Generated: ${new Date().toISOString().slice(0, 10)} by \`backend/scripts/locale-import/build-locale-batches.js\``,
    '',
    `**Total rows: ${total}** (existing curated: ${existing.length} · new from Wikidata/Wikipedia: ${newRows.length})`,
    '',
    'Excluded placeholder batches: `locale-import-batch-fr.csv`, `locale-import-batch-us.csv` (replaced by real places).',
    '',
    '| Letter | Rows | Countries (existing + new) |',
    '| --- | ---: | --- |',
    ...summary.map(
      (s) =>
        `| ${s.L} | ${s.count} | ${Object.entries(s.perC)
          .map(([k, v]) => `${k} ${v.existing ? `${v.existing}+` : ''}${v.added}`)
          .join(' · ')} |`,
    ),
    '',
    '## Rejected candidates',
    '',
    ...Object.entries(rejects).map(([k, v]) => `- ${k}: ${v}`),
    '',
  ];
  fs.writeFileSync(path.join(OUT_DIR, 'SUMMARY.md'), lines.join('\n'));
  console.log(`Wrote ${summary.length} letter files, ${total} rows (${newRows.length} new) → ${OUT_DIR}`);
  console.log('Rejects:', rejects);
}

main();
