#!/usr/bin/env node
/**
 * Fetch real, well-known places from Wikidata (+ English Wikipedia intros, Open-Meteo elevation)
 * for every country in country-quotas.js. Output feeds build-locale-batches.js.
 *
 * Stage 1  candidates: one SPARQL query per place class (worldwide), ranked by sitelinks.
 * Stage 2  selection:  per-country quota (minus existing curated rows) with category diversity caps.
 * Stage 3  details:    labels, admin region, city, UNESCO, P18 image, Commons category, enwiki intro, elevation.
 *
 * All HTTP responses are cached under Tool/Godevs/locale/.cache so re-runs are cheap and stable.
 *
 * Usage (from backend/):
 *   node scripts/locale-import/fetch-wikidata-locales.js [--only=IT,FR] [--buffer=1.35]
 * Output:
 *   Tool/Godevs/locale/.cache/wikidata-places.json
 */
const fs = require('fs');
const path = require('path');
const { sparql, fetchJson, isCached, qid, mapLimit, chunk, CACHE_ROOT, sleep } = require('./wiki-client');
const { COUNTRIES, BY_CODE } = require('./country-quotas');
const { loadExistingRows } = require('./existing-rows');

function arg(name, fallback = null) {
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : fallback;
}
const ONLY = arg('only') ? new Set(arg('only').split(',').map((s) => s.trim().toUpperCase())) : null;
const BUFFER = parseFloat(arg('buffer', '1.35'));
const OUT = path.join(CACHE_ROOT, 'wikidata-places.json');
const WP_DELAY_MS = parseInt(arg('wp-delay', '1100'), 10);

/**
 * Place classes: [QID, category_raw label, diversity group, min sitelinks]
 * Groups are capped per country so no country turns into "200 churches".
 */
const CLASSES = [
  ['Q570116', 'Tourist Attraction', 'landmark', 3],
  ['Q2319498', 'Architectural Landmark', 'landmark', 3],
  ['Q9259', 'World Heritage Site', 'landmark', 3],
  ['Q1081138', 'Historic Site', 'history', 3],
  ['Q33506', 'Museum', 'museum', 3],
  ['Q207694', 'Art Museum', 'museum', 3],
  ['Q2087181', 'Historic House Museum', 'museum', 3],
  ['Q839954', 'Archaeological Site', 'history', 3],
  ['Q15661340', 'Ancient City', 'history', 3],
  ['Q23413', 'Castle', 'history', 3],
  ['Q751876', 'Château', 'history', 3],
  ['Q57821', 'Fortification', 'history', 3],
  ['Q1785071', 'Fort', 'history', 3],
  ['Q16560', 'Palace', 'history', 3],
  ['Q35112127', 'Historic Building', 'history', 3],
  ['Q15243209', 'Historic District', 'history', 3],
  ['Q1497375', 'Architectural Ensemble', 'history', 3],
  ['Q53060', 'City Gate', 'history', 3],
  ['Q4989906', 'Monument', 'monument', 3],
  ['Q5003624', 'Memorial', 'monument', 3],
  ['Q575759', 'War Memorial', 'monument', 3],
  ['Q179700', 'Statue', 'monument', 3],
  ['Q44539', 'Temple', 'religious', 3],
  ['Q842402', 'Hindu Temple', 'religious', 3],
  ['Q5393308', 'Buddhist Temple', 'religious', 3],
  ['Q845945', 'Shinto Shrine', 'religious', 3],
  ['Q697295', 'Shrine', 'religious', 3],
  ['Q32815', 'Mosque', 'religious', 3],
  ['Q2977', 'Cathedral', 'religious', 3],
  ['Q163687', 'Basilica', 'religious', 3],
  ['Q16970', 'Church', 'religious', 4],
  ['Q44613', 'Monastery', 'religious', 3],
  ['Q160742', 'Abbey', 'religious', 3],
  ['Q34627', 'Synagogue', 'religious', 3],
  ['Q46169', 'National Park', 'park', 3],
  ['Q179049', 'Nature Reserve', 'park', 3],
  ['Q473972', 'Protected Area', 'park', 3],
  ['Q22698', 'Park', 'park', 3],
  ['Q22746', 'Urban Park', 'park', 3],
  ['Q1107656', 'Garden', 'park', 3],
  ['Q167346', 'Botanical Garden', 'park', 3],
  ['Q43501', 'Zoo', 'wildlife', 3],
  ['Q40080', 'Beach', 'coast', 3],
  ['Q23442', 'Island', 'coast', 4],
  ['Q187223', 'Lagoon', 'coast', 3],
  ['Q185113', 'Cape', 'coast', 4],
  ['Q39594', 'Bay', 'coast', 4],
  ['Q34763', 'Peninsula', 'coast', 4],
  ['Q8502', 'Mountain', 'mountain', 4],
  ['Q207326', 'Summit', 'mountain', 4],
  ['Q46831', 'Mountain Range', 'mountain', 4],
  ['Q8072', 'Volcano', 'mountain', 3],
  ['Q133056', 'Mountain Pass', 'mountain', 4],
  ['Q35666', 'Glacier', 'mountain', 3],
  ['Q23397', 'Lake', 'water', 4],
  ['Q34038', 'Waterfall', 'water', 3],
  ['Q35509', 'Cave', 'nature', 3],
  ['Q150784', 'Canyon', 'nature', 3],
  ['Q39816', 'Valley', 'nature', 4],
  ['Q4421', 'Forest', 'nature', 3],
  ['Q8514', 'Desert', 'nature', 3],
  ['Q2143825', 'Hiking Trail', 'nature', 3],
  ['Q12280', 'Bridge', 'structure', 4],
  ['Q12570', 'Suspension Bridge', 'structure', 3],
  ['Q12518', 'Tower', 'structure', 3],
  ['Q1440300', 'Observation Tower', 'structure', 3],
  ['Q11303', 'Skyscraper', 'structure', 4],
  ['Q39715', 'Lighthouse', 'structure', 3],
  ['Q12323', 'Dam', 'structure', 4],
  ['Q12284', 'Canal', 'structure', 4],
  ['Q483110', 'Stadium', 'structure', 5],
  ['Q174782', 'Square', 'urban', 3],
  ['Q37654', 'Market', 'urban', 3],
  ['Q24354', 'Theatre', 'urban', 3],
  ['Q7075', 'Library', 'urban', 4],
  ['Q194195', 'Amusement Park', 'urban', 3],
  ['Q2416723', 'Theme Park', 'urban', 3],
];
const CLASS_BY_Q = Object.fromEntries(CLASSES.map((c) => [c[0], c]));

/** Max share of a country's quota per diversity group. */
const GROUP_CAP = {
  landmark: 1,
  history: 0.4,
  museum: 0.2,
  monument: 0.12,
  religious: 0.22,
  park: 0.2,
  wildlife: 0.06,
  coast: 0.18,
  mountain: 0.15,
  water: 0.12,
  nature: 0.12,
  structure: 0.12,
  urban: 0.12,
};
/** Class preference when an item belongs to several classes (lower = better label). */
const CLASS_RANK = Object.fromEntries(CLASSES.map((c, i) => [c[0], i]));

const lastPct = {};
function progress(label, done, total) {
  const pct = total ? Math.floor((done / total) * 100) : 100;
  if (done === total || pct >= (lastPct[label] ?? -5) + 5) {
    lastPct[label] = pct;
    console.log(`  [${new Date().toLocaleTimeString()}] ${label}: ${done}/${total} (${pct}%)`);
  }
}

async function countryQidMap() {
  const rows = await sparql(`SELECT ?c ?iso WHERE { ?c wdt:P297 ?iso . }`);
  const map = {};
  for (const r of rows) {
    const code = r.iso.toUpperCase();
    if (BY_CODE[code]) map[qid(r.c)] = code;
  }
  // Kosovo has no ISO 3166-1 alpha-2 in Wikidata; Kingdom of the Netherlands / Danish Realm wrappers.
  map.Q1246 = 'XK';
  return map;
}

async function stage1Candidates(cMap) {
  const items = new Map(); // qid -> { qid, sl, lat, lng, countries:Set, classes:Set }
  for (const [cls, label, , minSl] of CLASSES) {
    const q = `SELECT ?item ?country ?sl ?coord WHERE {
      ?item wdt:P31 wd:${cls}; wikibase:sitelinks ?sl . FILTER(?sl >= ${minSl})
      ?item wdt:P17 ?country; wdt:P625 ?coord .
      [] schema:about ?item; schema:isPartOf <https://en.wikipedia.org/> .
      FILTER NOT EXISTS { ?item wdt:P576 [] }
    }`;
    let rows;
    try {
      rows = await sparql(q);
    } catch (e) {
      console.warn(`  ! ${cls} ${label}: ${e.message}`);
      continue;
    }
    let kept = 0;
    for (const r of rows) {
      const code = cMap[qid(r.country)];
      if (!code) continue;
      const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(r.coord);
      if (!m) continue;
      const id = qid(r.item);
      let it = items.get(id);
      if (!it) {
        it = { qid: id, sl: +r.sl, lng: +m[1], lat: +m[2], countries: new Set(), classes: new Set() };
        items.set(id, it);
      }
      it.countries.add(code);
      it.classes.add(cls);
      kept += 1;
    }
    console.log(`  ${cls.padEnd(9)} ${label.padEnd(24)} ${String(rows.length).padStart(6)} rows, ${kept} kept`);
    await sleep(500);
  }
  return items;
}

function primaryClass(it) {
  return [...it.classes].sort((a, b) => CLASS_RANK[a] - CLASS_RANK[b])[0];
}

function stage2Select(items, existingByCode) {
  // Assign multi-country items to the country with the smallest quota (helps small countries).
  const byCountry = {};
  for (const it of items.values()) {
    const code = [...it.countries].sort((a, b) => BY_CODE[a].quota - BY_CODE[b].quota)[0];
    it.country = code;
    it.cls = primaryClass(it);
    (byCountry[code] = byCountry[code] || []).push(it);
  }
  const selected = [];
  for (const { code, quota } of Object.values(BY_CODE)) {
    if (ONLY && !ONLY.has(code)) continue;
    const have = existingByCode[code] || 0;
    const need = Math.max(0, quota - have);
    if (!need) continue;
    const want = Math.ceil(need * BUFFER);
    const pool = (byCountry[code] || []).sort((a, b) => b.sl - a.sl || a.qid.localeCompare(b.qid));
    const used = {};
    const picked = new Set();
    // pass 1: respect caps; pass 2: fill remaining ignoring caps
    for (const strict of [true, false]) {
      for (const it of pool) {
        if (picked.size >= want) break;
        if (picked.has(it.qid)) continue;
        const g = CLASS_BY_Q[it.cls][2];
        if (strict && (used[g] || 0) >= Math.max(2, Math.ceil(want * GROUP_CAP[g]))) continue;
        used[g] = (used[g] || 0) + 1;
        picked.add(it.qid);
        selected.push(it);
      }
    }
    console.log(`  ${code} need ${need} (have ${have}) → pool ${pool.length}, picked ${picked.size}`);
  }
  return selected;
}

async function adminUnits() {
  // First-level admin divisions (states/provinces/regions) with optional ISO 3166-2 code.
  const rows = await sparql(`SELECT ?adm ?admLabel ?iso2 WHERE {
    ?adm wdt:P31/wdt:P279* wd:Q10864048 .
    FILTER NOT EXISTS { ?adm wdt:P576 [] }
    OPTIONAL { ?adm wdt:P300 ?iso2 }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  }`);
  const map = {};
  for (const r of rows) map[qid(r.adm)] = { label: r.admLabel, iso2: r.iso2 || '' };
  return map;
}

async function stage3Details(selected, admins) {
  const details = {};
  const batches = chunk(selected.map((s) => s.qid), 200);
  let n = 0;
  await mapLimit(batches, 2, async (ids) => {
    const values = ids.map((q) => `wd:${q}`).join(' ');
    const [base, chain] = await Promise.all([
      sparql(`SELECT ?item ?itemLabel ?itemDescription ?loc ?locLabel ?img ?commons ?elev ?whs ?article WHERE {
        VALUES ?item { ${values} }
        OPTIONAL { ?item wdt:P131 ?loc . }
        OPTIONAL { ?item wdt:P18 ?img . }
        OPTIONAL { ?item wdt:P373 ?commons . }
        OPTIONAL { ?item p:P2044/psn:P2044/wikibase:quantityAmount ?elev . }
        OPTIONAL { ?item wdt:P1435 wd:Q9259 . BIND(1 AS ?whs) }
        OPTIONAL { ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/> . }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
      }`),
      sparql(`SELECT ?item ?a WHERE { VALUES ?item { ${values} } ?item wdt:P131+ ?a . }`),
    ]);
    for (const r of base) {
      const id = qid(r.item);
      const d =
        details[id] ||
        (details[id] = {
          label: r.itemLabel,
          wdDescription: r.itemDescription || '',
          locs: [],
          images: [],
          commons: r.commons || '',
          elev: null,
          whs: false,
          article: r.article || '',
          admin: null,
        });
      if (r.loc && !d.locs.find((l) => l.qid === qid(r.loc))) d.locs.push({ qid: qid(r.loc), label: r.locLabel });
      if (r.img && !d.images.includes(r.img)) d.images.push(r.img);
      if (r.elev != null && d.elev == null) d.elev = Math.round(parseFloat(r.elev));
      if (r.whs) d.whs = true;
      if (!d.commons && r.commons) d.commons = r.commons;
    }
    // Walk P131+ (unordered) — pick first first-level unit hit, preferring direct loc.
    const ups = {};
    for (const r of chain) (ups[qid(r.item)] = ups[qid(r.item)] || []).push(qid(r.a));
    for (const id of ids) {
      const d = details[id];
      if (!d) continue;
      const direct = d.locs.map((l) => l.qid);
      const all = [...direct, ...(ups[id] || [])];
      const hit = all.find((a) => admins[a]);
      if (hit) d.admin = { qid: hit, ...admins[hit] };
    }
    n += ids.length;
    progress('details', n, selected.length);
  });
  console.log();
  return details;
}

async function wikipediaIntros(details) {
  const titles = [];
  for (const d of Object.values(details)) {
    if (d.article) {
      d.wpTitle = decodeURIComponent(d.article.split('/wiki/')[1] || '').replace(/_/g, ' ');
      if (d.wpTitle) titles.push(d.wpTitle);
    }
  }
  const byTitle = {};
  const batches = chunk([...new Set(titles)], 20);
  let n = 0;
  let failed = 0;
  // Serial + paced: en.wikipedia rate-limits anonymous clients per IP (HTTP 429, retry-after ~30s).
  await mapLimit(batches, 1, async (ts) => {
    const url =
      'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1' +
      '&prop=extracts&exintro=1&explaintext=1&exsentences=3&exlimit=20&titles=' +
      encodeURIComponent(ts.join('|'));
    try {
      const cached = isCached('wikipedia', `${url}\n`);
      const j = await fetchJson(url, {}, { ns: 'wikipedia', retries: 12 });
      if (!cached) await sleep(WP_DELAY_MS);
      const redirect = {};
      for (const r of j.query?.redirects || []) redirect[r.to] = r.from;
      for (const r of j.query?.normalized || []) redirect[r.to] = r.from;
      for (const p of j.query?.pages || []) {
        if (p.extract) {
          byTitle[p.title] = p.extract;
          if (redirect[p.title]) byTitle[redirect[p.title]] = p.extract;
        }
      }
    } catch (e) {
      failed += 1;
      console.warn(`  ! wikipedia batch failed (${failed}): ${e.message} — rerun later to fill from cache`);
    }
    n += ts.length;
    progress('wikipedia', n, titles.length);
  });
  if (failed) console.warn(`  ${failed} wikipedia batches failed; those places fall back to Wikidata descriptions`);
  for (const d of Object.values(details)) d.extract = d.wpTitle ? byTitle[d.wpTitle] || '' : '';
}

async function elevations(selected, details) {
  // Open Topo Data (global "mapzen" DEM): 100 points/request, max 1 request/second, 1000 requests/day.
  // (Open-Meteo's free tier counts each point as a call → 10k/day, too low for 25k+ points.)
  const need = selected.filter((s) => details[s.qid] && details[s.qid].elev == null);
  const batches = chunk(need, 100);
  let n = 0;
  for (const b of batches) {
    const locs = b.map((s) => `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join('|');
    const url = `https://api.opentopodata.org/v1/mapzen?locations=${locs}`;
    try {
      const cached = isCached('elevation-otd', `${url}\n`);
      const j = await fetchJson(url, {}, { ns: 'elevation-otd', retries: 8 });
      (j.results || []).forEach((r, i) => {
        if (r && Number.isFinite(r.elevation)) details[b[i].qid].elev = Math.round(r.elevation);
      });
      if (!cached) await sleep(1100);
    } catch (e) {
      console.warn(`  ! elevation batch failed: ${e.message}`);
    }
    n += b.length;
    progress('elevation', n, need.length);
  }
}

async function main() {
  const existing = loadExistingRows();
  const existingByCode = {};
  for (const r of existing) existingByCode[r.country_code] = (existingByCode[r.country_code] || 0) + 1;
  console.log(`Existing curated rows: ${existing.length}`);

  console.log('Country QIDs…');
  const cMap = await countryQidMap();
  console.log('Stage 1: candidates per class…');
  const items = await stage1Candidates(cMap);
  console.log(`  ${items.size} unique candidate items`);

  console.log('Stage 2: per-country selection…');
  const selected = stage2Select(items, existingByCode);
  console.log(`  selected ${selected.length}`);

  console.log('Stage 3: details…');
  const admins = await adminUnits();
  const details = await stage3Details(selected, admins);
  await wikipediaIntros(details);
  await elevations(selected, details);

  const out = selected
    .filter((s) => details[s.qid])
    .map((s) => ({
      qid: s.qid,
      sitelinks: s.sl,
      country_code: s.country,
      countries: [...s.countries],
      lat: s.lat,
      lng: s.lng,
      classQid: s.cls,
      category: CLASS_BY_Q[s.cls][1],
      group: CLASS_BY_Q[s.cls][2],
      allClasses: [...s.classes].map((c) => CLASS_BY_Q[c][1]),
      ...details[s.qid],
    }));
  fs.writeFileSync(OUT, JSON.stringify(out));
  console.log(`Wrote ${out.length} places → ${OUT}`);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { CLASSES };
