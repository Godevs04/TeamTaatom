#!/usr/bin/env node
/**
 * Download 2 freely-licensed Wikimedia Commons photos per locale into the importer's folder layout:
 *   <images-root>/images/<source_id>/01.jpg  (cover)
 *   <images-root>/images/<source_id>/02.jpg
 *   <images-root>/images/<source_id>/ATTRIBUTION.json   (ignored by importer — not an image ext)
 * plus <images-root>/images/attribution-<LETTER>.csv  (file, author, license, source URL).
 *
 * Candidate sources, in order:
 *   1. Wikidata P18 image(s)                 (from v2/_meta/locale-meta-<L>.json)
 *   2. Files in the item's Commons category  (P373)
 *   3. Geotagged Commons files within 500 m whose file name contains a distinctive word of the place name
 *      (also the only source for older curated rows without a QID)
 * Filters: JPEG/PNG/WebP, original ≥ 1200 px long edge, aspect 0.9–2.6 (landscape preferred),
 * no maps/logos/flags/diagrams, free licence only (CC0 / CC BY / CC BY-SA / PD).
 * Downloads the 1280-px Wikimedia thumbnail (standard bucket; cache-friendly, ~150–350 KB).
 *
 * Resumable: places whose folder already has 2 images are skipped.
 *
 * Usage (from backend/):
 *   LOCALE_UA_CONTACT=<email> node scripts/locale-import/fetch-commons-images.js --letters=Q,O \
 *     [--images-root=../Tool/Godevs/locale/templates/v2] [--limit=50] [--concurrency=3]
 */
const fs = require('fs');
const path = require('path');
const { fetchJson, mapLimit, chunk, sleep, UA } = require('./wiki-client');
const { TEMPLATES, readCsvObjects } = require('./existing-rows');

function arg(name, fallback = null) {
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : fallback;
}
const V2 = path.join(TEMPLATES, 'v2');
const IMAGES_ROOT = path.resolve(arg('images-root', V2));
const LETTERS = (arg('letters', '') || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const LIMIT = parseInt(arg('limit', '0'), 10) || 0;
const CONCURRENCY = parseInt(arg('concurrency', '3'), 10);
const THUMB_W = 1280;
const PER_PLACE = 2;
const MIN_FREE_GB = parseFloat(arg('min-free-gb', '1.5'));
const REPORT_ONLY = process.argv.includes('--report-only');
const RETRY_MISSING = process.argv.includes('--retry-missing');

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const IIPROP = 'url|size|mime|extmetadata';
const BAD_TITLE = /\b(map|karte|carte|mapa|locator|location|logo|flag|coat[ _]of[ _]arms|wappen|seal|emblem|diagram|plan|plano|grundriss|schema|chart|graph|stamp|banknote|coin|signature|icon|svg|tomb[ _]?stone|plaque|sign|interior[ _]of[ _]bus|screenshot|poster|drawing|engraving|painting|lithograph|postcard)\b/i;
const FREE_LICENSE = /^(cc0|cc[- ]by(-sa)?( \d(\.\d)?)?.*|public domain|pd.*|attribution.*|no restrictions)$/i;

const GENERIC = new Set(('the of and de la le les du des del della di da do dos das el al en in on at to for a an ' +
  'stadium museum church cathedral temple mosque park national island islands lake mount mountain river bay beach ' +
  'palace castle fort tower bridge garden gardens square monument memorial house hall center centre old new great ' +
  'saint san santa st city town village district region province state reserve nature falls waterfall valley cave ' +
  'art arts history historical museo musee kirche iglesia chiesa basilica shrine site archaeological ruins').split(' '));
function fold(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function nameTokens(name) {
  return fold(name).replace(/[^a-z0-9]+/g, ' ').split(' ').filter((t) => t.length >= 4 && !GENERIC.has(t));
}
function titleMatches(title, tokens) {
  if (!tokens.length) return false;
  const t = fold(title).replace(/[^a-z0-9]+/g, ' ');
  return tokens.some((tok) => t.includes(tok));
}

function stripHtml(s) {
  return String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}
function fileTitleFromP18(url) {
  const name = decodeURIComponent(url.split('/Special:FilePath/')[1] || '');
  return name ? `File:${name.replace(/_/g, ' ')}` : null;
}

async function commons(params) {
  const qs = new URLSearchParams({ format: 'json', formatversion: '2', ...params }).toString();
  return fetchJson(`${COMMONS_API}?${qs}`, {}, { ns: 'commons', retries: 10 });
}

/** Normalise one imageinfo page → candidate or null. */
function toCandidate(page, source) {
  const ii = page && page.imageinfo && page.imageinfo[0];
  if (!ii || !ii.thumburl) return null;
  const title = page.title || '';
  if (!/^image\/(jpeg|png|webp)$/.test(ii.mime)) return null;
  if (BAD_TITLE.test(title.replace(/^File:/, '').replace(/[_.-]/g, ' '))) return null;
  const w = ii.width;
  const h = ii.height;
  const p18 = source === 'p18';
  if (!w || !h || Math.max(w, h) < (p18 ? 800 : 1200)) return null;
  const ratio = w / h;
  if (ratio < (p18 ? 0.6 : 0.9) || ratio > (p18 ? 3 : 2.6)) return null;
  const md = ii.extmetadata || {};
  const lic = stripHtml(md.LicenseShortName && md.LicenseShortName.value);
  if (!lic || !FREE_LICENSE.test(lic) || /\b(nc|nd)\b/i.test(lic)) return null;
  const cat = stripHtml(md.Categories && md.Categories.value);
  if (/maps|logos|flags|diagrams|coats of arms/i.test(cat)) return null;
  return {
    title,
    source,
    width: w,
    height: h,
    ratio,
    mime: ii.mime,
    thumb: ii.thumburl,
    page: ii.descriptionurl,
    license: lic,
    licenseUrl: stripHtml(md.LicenseUrl && md.LicenseUrl.value),
    author: stripHtml(md.Artist && md.Artist.value).slice(0, 200) || 'Unknown',
    credit: stripHtml(md.Credit && md.Credit.value).slice(0, 200),
  };
}

function score(c) {
  // Prefer P18, then landscape near 4:3–16:9, then resolution.
  let s = 0;
  if (c.source === 'p18') s += 100;
  if (c.source === 'category') s += 20;
  if (c.nameMatch) s += 40;
  if (c.ratio >= 1.25 && c.ratio <= 1.9) s += 30;
  else if (c.ratio >= 1.1) s += 15;
  s += Math.min(20, (c.width * c.height) / 1e6);
  return s;
}

async function infoForTitles(titles) {
  const out = [];
  for (const ts of chunk(titles, 50)) {
    const j = await commons({ action: 'query', titles: ts.join('|'), prop: 'imageinfo', iiprop: IIPROP, iiurlwidth: String(THUMB_W) });
    for (const p of (j.query && j.query.pages) || []) out.push(p);
  }
  return out;
}

async function candidatesFor(row, meta) {
  const cands = [];
  const seen = new Set();
  const tokens = nameTokens(row.name);
  const push = (pages, source) => {
    for (const p of pages) {
      if (seen.has(p.title)) continue;
      seen.add(p.title);
      const c = toCandidate(p, source);
      if (!c) continue;
      c.nameMatch = titleMatches(c.title, tokens);
      // Nearby geotagged photos are only trusted when the file name names the place.
      if (source === 'geosearch' && !c.nameMatch) continue;
      cands.push(c);
    }
  };
  if (meta && meta.p18 && meta.p18.length) {
    push(await infoForTitles(meta.p18.map(fileTitleFromP18).filter(Boolean)), 'p18');
  }
  if (cands.length < PER_PLACE && meta && meta.commonsCategory) {
    const j = await commons({
      action: 'query',
      generator: 'categorymembers',
      gcmtitle: `Category:${meta.commonsCategory}`,
      gcmtype: 'file',
      gcmlimit: '25',
      prop: 'imageinfo',
      iiprop: IIPROP,
      iiurlwidth: String(THUMB_W),
    });
    push((j.query && j.query.pages) || [], 'category');
  }
  if (cands.length < PER_PLACE) {
    const lat = parseFloat(row.latitude);
    const lng = parseFloat(row.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const j = await commons({
        action: 'query',
        generator: 'geosearch',
        ggscoord: `${lat}|${lng}`,
        ggsradius: '500',
        ggsnamespace: '6',
        ggslimit: '20',
        prop: 'imageinfo',
        iiprop: IIPROP,
        iiurlwidth: String(THUMB_W),
      });
      push((j.query && j.query.pages) || [], 'geosearch');
    }
  }
  return cands.sort((a, b) => score(b) - score(a));
}

const MAX_429_PER_FILE = 2; // thumb server 429s some files persistently — move on to the next candidate
const MAX_CANDIDATES = 8;
const PLACE_BUDGET_MS = 90000;

async function download(url, dest) {
  let limited = 0;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(90000) });
      if (res.status === 429 || res.status >= 500) {
        const ra = Math.min(20, parseInt(res.headers.get('retry-after') || '0', 10) || 5 * (attempt + 1));
        if (res.status === 429 && (limited += 1) >= MAX_429_PER_FILE) throw new Error('thumb rate-limited');
        await sleep((ra + 1) * 1000);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const jpg = buf[0] === 0xff && buf[1] === 0xd8;
      const png = buf[0] === 0x89 && buf[1] === 0x50;
      const webp = buf.slice(8, 12).toString() === 'WEBP';
      if (!(jpg || png || webp) || buf.length < 15000) throw new Error('not a valid image');
      const ext = jpg ? '.jpg' : png ? '.png' : '.webp';
      fs.writeFileSync(dest + ext, buf);
      return { ext, bytes: buf.length };
    } catch (e) {
      if (attempt === 5 || e.message === 'not a valid image' || e.message === 'thumb rate-limited') throw e;
      await sleep(3000 * (attempt + 1));
    }
  }
  throw new Error('download failed');
}

function imagesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /^\d\d\.(jpg|jpeg|png|webp)$/i.test(f));
}

function freeGb(dir) {
  try {
    const s = fs.statfsSync(dir);
    return (s.bavail * s.bsize) / 1024 ** 3;
  } catch {
    return Infinity;
  }
}

const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

/** Rebuild attribution-<L>.csv / missing-<L>.csv from the per-place folders (safe after interrupted runs). */
function writeReports(L, rows, imgDir) {
  const attr = ['source_id,name,file,commons_title,author,license,license_url,source_page,found_via'];
  const miss = ['source_id,name,country,images_found'];
  for (const row of rows) {
    const dir = path.join(IMAGES_ROOT, row.image_folder || `images/${row.source_id}`);
    const imgs = imagesIn(dir);
    const af = path.join(dir, 'ATTRIBUTION.json');
    const credits = fs.existsSync(af) ? JSON.parse(fs.readFileSync(af, 'utf8')) : [];
    for (const c of credits) {
      if (!imgs.includes(c.file)) continue;
      attr.push([row.source_id, row.name, c.file, c.title, c.author, c.license, c.licenseUrl, c.page, c.source].map(csvCell).join(','));
    }
    if (imgs.length < PER_PLACE) miss.push([row.source_id, row.name, row.country, imgs.length].map(csvCell).join(','));
  }
  fs.writeFileSync(path.join(imgDir, `attribution-${L}.csv`), `${attr.join('\n')}\n`);
  fs.writeFileSync(path.join(imgDir, `missing-${L}.csv`), `${miss.join('\n')}\n`);
}

async function runLetter(L) {
  const csv = path.join(V2, `locale-import-${L}.csv`);
  if (!fs.existsSync(csv)) return null;
  const metaFile = path.join(V2, '_meta', `locale-meta-${L}.json`);
  const meta = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};
  let rows = readCsvObjects(csv);
  if (LIMIT) rows = rows.slice(0, LIMIT);
  const imgDir = path.join(IMAGES_ROOT, 'images');
  fs.mkdirSync(imgDir, { recursive: true });

  const stats = { places: rows.length, done: 0, skipped: 0, full: 0, partial: 0, none: 0, bytes: 0 };
  const attribution = [];
  const missing = [];
  let n = 0;
  let lastPct = -5;
  let stopped = false;
  // Places already searched (any outcome) — skipped on resume unless --retry-missing.
  const triedFile = path.join(imgDir, `.tried-${L}.txt`);
  const tried = new Set(fs.existsSync(triedFile) ? fs.readFileSync(triedFile, 'utf8').split('\n').filter(Boolean) : []);

  await mapLimit(rows, CONCURRENCY, async (row) => {
    if (stopped) return;
    const dir = path.join(IMAGES_ROOT, row.image_folder || `images/${row.source_id}`);
    const have = imagesIn(dir);
    if (REPORT_ONLY || have.length >= PER_PLACE || (!RETRY_MISSING && tried.has(row.source_id))) {
      stats.skipped += 1;
    } else {
      if (freeGb(IMAGES_ROOT) < MIN_FREE_GB) {
        if (!stopped) console.warn(`  ! free disk below ${MIN_FREE_GB} GB — stopping (resume later / use --images-root on another drive)`);
        stopped = true;
        return;
      }
      try {
        const cands = await candidatesFor(row, meta[row.source_id]);
        fs.mkdirSync(dir, { recursive: true });
        const credits = [];
        let idx = have.length;
        const started = Date.now();
        for (const c of cands.slice(0, MAX_CANDIDATES)) {
          if (idx >= PER_PLACE || Date.now() - started > PLACE_BUDGET_MS) break;
          const slot = String(idx + 1).padStart(2, '0');
          try {
            const { ext, bytes } = await download(c.thumb, path.join(dir, slot));
            stats.bytes += bytes;
            idx += 1;
            const rec = { file: `${slot}${ext}`, title: c.title, source: c.source, author: c.author, license: c.license, licenseUrl: c.licenseUrl, page: c.page };
            credits.push(rec);
            attribution.push([row.source_id, row.name, rec.file, c.title, c.author, c.license, c.licenseUrl, c.page, c.source]);
          } catch {
            /* try next candidate */
          }
        }
        if (credits.length) {
          const prevFile = path.join(dir, 'ATTRIBUTION.json');
          const prev = fs.existsSync(prevFile) ? JSON.parse(fs.readFileSync(prevFile, 'utf8')) : [];
          fs.writeFileSync(prevFile, JSON.stringify([...prev, ...credits], null, 1));
        }
        fs.appendFileSync(triedFile, `${row.source_id}\n`);
        if (idx >= PER_PLACE) stats.full += 1;
        else if (idx > 0) {
          stats.partial += 1;
          missing.push([row.source_id, row.name, row.country, idx]);
        } else {
          stats.none += 1;
          missing.push([row.source_id, row.name, row.country, 0]);
          if (fs.existsSync(dir) && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
        }
      } catch (e) {
        stats.none += 1;
        missing.push([row.source_id, row.name, row.country, `error: ${e.message}`]);
      }
    }
    n += 1;
    const pct = Math.floor((n / rows.length) * 100);
    if (pct >= lastPct + 5 || n === rows.length) {
      lastPct = pct;
      console.log(
        `  [${new Date().toLocaleTimeString()}] ${L}: ${n}/${rows.length} (${pct}%) · 2 imgs ${stats.full + stats.skipped} · 1 img ${stats.partial} · none ${stats.none} · ${(stats.bytes / 1024 ** 2).toFixed(0)} MB · free ${freeGb(IMAGES_ROOT).toFixed(1)} GB`,
      );
    }
  });

  writeReports(L, rows, imgDir);
  return { ...stats, stopped };
}

async function main() {
  const letters = LETTERS.length
    ? LETTERS
    : fs.readdirSync(V2).map((f) => (f.match(/^locale-import-([A-Z])\.csv$/) || [])[1]).filter(Boolean);
  console.log(`Images root: ${IMAGES_ROOT} · letters: ${letters.join(',')} · free ${freeGb(IMAGES_ROOT).toFixed(1)} GB`);
  for (const L of letters) {
    const s = await runLetter(L);
    if (!s) continue;
    const avg = s.full + s.partial ? s.bytes / 1024 / ((s.full * 2 + s.partial) || 1) : 0;
    console.log(`  ✔ ${L}: places ${s.places} · already done ${s.skipped} · 2 imgs ${s.full} · 1 img ${s.partial} · none ${s.none} · ${(s.bytes / 1024 ** 2).toFixed(0)} MB (avg ${avg.toFixed(0)} KB/img)`);
    if (s.stopped) break;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
