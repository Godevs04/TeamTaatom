#!/usr/bin/env node
/**
 * Small helpers for locale-push.sh (keeps the shell script free of CSV/JSON parsing).
 *
 *   node push-helper.js inventory <dataDir>          → "L rows withAnyImage withTwoImages" per letter file
 *   node push-helper.js target <envFile>             → "host|database|bucket" (never prints credentials)
 *   node push-helper.js totals <report.json>         → "ok fail skipped created uploaded imagesOk"
 *   node push-helper.js failed <report.json> <out>   → writes failed/skipped rows to CSV, prints counts
 */
const fs = require('fs');
const path = require('path');
const { readCsvObjects } = require('./existing-rows');

const IMG_RE = /\.(jpe?g|png|webp|gif)$/i;

function inventory(dataDir) {
  const files = fs
    .readdirSync(dataDir)
    .filter((f) => /^locale-import-[A-Z]\.csv$/.test(f))
    .sort();
  for (const f of files) {
    const letter = f.slice(-5, -4);
    const rows = readCsvObjects(path.join(dataDir, f));
    let any = 0;
    let two = 0;
    for (const r of rows) {
      const folder = (r.image_folder || '').trim();
      if (!folder) continue;
      const dir = path.join(dataDir, folder);
      if (!fs.existsSync(dir)) continue;
      const n = fs.readdirSync(dir).filter((x) => IMG_RE.test(x)).length;
      if (n >= 1) any += 1;
      if (n >= 2) two += 1;
    }
    console.log(`${letter} ${rows.length} ${any} ${two}`);
  }
}

function readEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

function target(envFile) {
  const env = readEnv(envFile);
  const url = env.MONGO_URL || '';
  let host = '(MONGO_URL missing)';
  let db = '-';
  const m = url.match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)(?:\/([^?]*))?/);
  if (m) {
    host = m[1];
    db = m[2] || '(default)';
  }
  console.log(`${host}|${db}|${env.SEVALLA_STORAGE_BUCKET || '(bucket missing)'}`);
}

function totals(reportFile) {
  const t = JSON.parse(fs.readFileSync(reportFile, 'utf8')).totals || {};
  const g = (k) => t[k] || 0;
  console.log([g('ok'), g('fail'), g('skipped'), g('created'), g('uploaded'), g('imagesOk')].join(' '));
}

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function failed(reportFile, outFile) {
  const rows = JSON.parse(fs.readFileSync(reportFile, 'utf8')).rows || [];
  const bad = rows.filter((r) => r.status === 'FAIL' || r.status === 'SKIP');
  const lines = ['source_id,name,status,reason'];
  for (const r of bad) {
    const reason = r.status === 'SKIP' ? r.skipReason : (r.errors || []).join(' | ');
    lines.push([r.sourceId, r.mongoPreview && r.mongoPreview.name, r.status, reason].map(csvCell).join(','));
  }
  if (bad.length) fs.writeFileSync(outFile, `${lines.join('\n')}\n`);
  const f = bad.filter((r) => r.status === 'FAIL').length;
  console.log(`${f} ${bad.length - f}`);
}

const [cmd, a, b] = process.argv.slice(2);
if (cmd === 'inventory') inventory(a);
else if (cmd === 'target') target(a);
else if (cmd === 'totals') totals(a);
else if (cmd === 'failed') failed(a, b);
else {
  console.error('usage: push-helper.js inventory|target|totals|failed ...');
  process.exit(2);
}
