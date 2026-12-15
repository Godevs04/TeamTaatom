/**
 * Load existing *real* curated import rows (already templated / possibly in prod).
 * Placeholder batches (batch-fr, batch-us) are intentionally excluded — replaced by Wikidata data.
 */
const fs = require('fs');
const path = require('path');

const TEMPLATES = path.resolve(__dirname, '../../../Tool/Godevs/locale/templates');
const REAL_BATCHES = [
  'locale-import-batch-1.csv',
  'locale-import-batch-2c.csv',
  'locale-import-batch-e.csv',
  'locale-import-batch-f.csv',
  'locale-import-batch-h.csv',
  'locale-import-batch-jp.csv',
];
const PLACEHOLDER_BATCHES = ['locale-import-batch-fr.csv', 'locale-import-batch-us.csv'];

const HEADERS = [
  'source_id', 'name', 'country', 'country_code', 'state_province', 'state_code', 'city',
  'description', 'spot_types', 'category_raw', 'subcategory_raw', 'travel_info',
  'latitude', 'longitude', 'altitude', 'display_order', 'unesco', 'best_season',
  'image_folder', 'image_1', 'image_2', 'image_3',
];

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function readCsvObjects(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  const [head, ...rest] = parseCsv(text);
  const h = head.map((x) => x.replace(/^﻿/, '').trim());
  return rest.map((cells) => Object.fromEntries(h.map((k, i) => [k, (cells[i] ?? '').trim()])));
}

function escapeCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows, headers = HEADERS) {
  return `${[headers.join(','), ...rows.map((r) => headers.map((k) => escapeCell(r[k])).join(','))].join('\n')}\n`;
}

function loadExistingRows() {
  const out = [];
  for (const f of REAL_BATCHES) {
    for (const r of readCsvObjects(path.join(TEMPLATES, f))) out.push({ ...r, _batch: f });
  }
  return out;
}

module.exports = { TEMPLATES, REAL_BATCHES, PLACEHOLDER_BATCHES, HEADERS, readCsvObjects, toCsv, loadExistingRows };
