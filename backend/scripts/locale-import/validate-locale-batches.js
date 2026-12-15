#!/usr/bin/env node
/**
 * Validate Tool/Godevs/locale/templates/v2/locale-import-*.csv before import.
 *
 * Usage (from backend/):
 *   node scripts/locale-import/validate-locale-batches.js [--min-total=20000]
 * Exit code 1 on any error.
 */
const fs = require('fs');
const path = require('path');
const { TEMPLATES, HEADERS, readCsvObjects } = require('./existing-rows');
const { CANONICAL } = require('./spot-type-map');
const { BY_CODE, letterOf } = require('./country-quotas');

const DIR = path.join(TEMPLATES, 'v2');
const MIN_TOTAL = parseInt((process.argv.find((a) => a.startsWith('--min-total=')) || '=20000').split('=')[1], 10);
const TRAVEL = new Set(['Drivable', 'Walkable', 'Public Transport', 'Flight Required', 'Not Accessible']);
const UNESCO = new Set(['Yes', 'No', 'Tentative', '']);
const PLACEHOLDER = /\b(museum|park|historic site|beach|temple|church)\s+[A-Z][\w\s]*\s+\d{3}\b/i;

function km(a, b, c, d) {
  const r = Math.PI / 180;
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
function median(a) {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

const errors = [];
const warnings = [];
const ids = new Map();
const perCountry = {};
let total = 0;

const files = fs.readdirSync(DIR).filter((f) => /^locale-import-[A-Z]\.csv$/.test(f)).sort();
for (const f of files) {
  const L = f.match(/-([A-Z])\.csv$/)[1];
  const text = fs.readFileSync(path.join(DIR, f), 'utf8');
  if (text.charCodeAt(0) === 0xfeff) errors.push(`${f}: has UTF-8 BOM`);
  const header = text.split('\n')[0].trim();
  if (header !== HEADERS.join(',')) errors.push(`${f}: header mismatch`);
  const rows = readCsvObjects(path.join(DIR, f));
  total += rows.length;
  rows.forEach((r, i) => {
    const at = `${f}:${i + 2} ${r.source_id}`;
    if (!r.source_id) errors.push(`${at}: missing source_id`);
    else if (ids.has(r.source_id)) errors.push(`${at}: duplicate source_id (also ${ids.get(r.source_id)})`);
    else ids.set(r.source_id, f);
    for (const k of ['name', 'country', 'country_code', 'city']) if (!r[k]) errors.push(`${at}: missing ${k}`);
    if (r.city && r.city.length > 50) errors.push(`${at}: city > 50 chars`);
    if (!/^[A-Z]{2}$/.test(r.country_code)) errors.push(`${at}: bad country_code ${r.country_code}`);
    const cName = BY_CODE[r.country_code] ? BY_CODE[r.country_code].name : r.country;
    if (letterOf(cName) !== L) errors.push(`${at}: country ${cName} in wrong letter file`);
    if (r.travel_info && !TRAVEL.has(r.travel_info)) errors.push(`${at}: travel_info "${r.travel_info}"`);
    if (!UNESCO.has(r.unesco)) warnings.push(`${at}: unesco "${r.unesco}"`);
    const st = (r.spot_types || '').split('|').filter(Boolean);
    if (!st.length) warnings.push(`${at}: no spot_types`);
    for (const s of st) if (!CANONICAL.includes(s)) errors.push(`${at}: non-canonical spot type "${s}"`);
    const lat = parseFloat(r.latitude);
    const lng = parseFloat(r.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      errors.push(`${at}: bad coords ${r.latitude},${r.longitude}`);
    } else {
      (perCountry[r.country_code] = perCountry[r.country_code] || []).push({ at, lat, lng, name: r.name });
    }
    if (PLACEHOLDER.test(r.name)) errors.push(`${at}: placeholder-looking name "${r.name}"`);
    if (r.image_folder !== `images/${r.source_id}`) warnings.push(`${at}: image_folder != images/<source_id>`);
    if (!r.description || r.description.length < 20) warnings.push(`${at}: short description`);
  });
}

// Coordinate outliers: far from the country's median point (overseas territories show up here — review, not error).
const WIDE = new Set(['US', 'RU', 'FR', 'CA', 'AU', 'CN', 'BR', 'GB', 'NL', 'DK', 'NO', 'CL', 'EC', 'ES', 'PT', 'NZ', 'KI', 'FM', 'MH', 'ID', 'IN', 'AR']);
let outliers = 0;
for (const [cc, pts] of Object.entries(perCountry)) {
  if (pts.length < 5) continue;
  const mLat = median(pts.map((p) => p.lat));
  const mLng = median(pts.map((p) => p.lng));
  const lim = WIDE.has(cc) ? 6000 : 1500;
  for (const p of pts) {
    if (km(mLat, mLng, p.lat, p.lng) > lim) {
      outliers += 1;
      warnings.push(`${p.at}: coords ${p.lat},${p.lng} far (> ${lim} km) from ${cc} median — check`);
    }
  }
}

if (total < MIN_TOTAL) errors.push(`total rows ${total} < required ${MIN_TOTAL}`);

console.log(`Files: ${files.length} · rows: ${total} · countries: ${Object.keys(perCountry).length} · coord outliers: ${outliers}`);
console.log(`Errors: ${errors.length} · Warnings: ${warnings.length}`);
errors.slice(0, 50).forEach((e) => console.log(`  ERROR ${e}`));
warnings.slice(0, 40).forEach((w) => console.log(`  warn  ${w}`));
if (warnings.length > 40) console.log(`  … ${warnings.length - 40} more warnings`);
process.exit(errors.length ? 1 : 0);
