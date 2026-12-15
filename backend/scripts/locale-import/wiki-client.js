/**
 * Small HTTP helpers for Wikidata SPARQL / Wikipedia / Open-Meteo with on-disk cache.
 * Used by fetch-wikidata-locales.js and build-locale-batches.js.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Wikimedia API policy: identify bulk clients with a contact. Set LOCALE_UA_CONTACT=<email or URL>.
const CONTACT = process.env.LOCALE_UA_CONTACT || '';
const UA = CONTACT
  ? `locale-import-script/1.0 (${CONTACT}) node-fetch`
  : 'locale-import-script/1.0 (bulk locale data prep)';
const CACHE_ROOT = path.resolve(__dirname, '../../../Tool/Godevs/locale/.cache');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function cachePath(ns, key) {
  const h = crypto.createHash('sha1').update(key).digest('hex');
  const dir = path.join(CACHE_ROOT, ns);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${h}.json`);
}

function isCached(ns, key) {
  return fs.existsSync(cachePath(ns, key));
}

async function fetchJson(url, opts = {}, { retries = 5, ns = 'http', cacheKey = null } = {}) {
  const key = cacheKey || `${url}\n${opts.body || ''}`;
  const file = cachePath(ns, key);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, {
        ...opts,
        signal: AbortSignal.timeout(90000),
        headers: { 'User-Agent': UA, 'Api-User-Agent': UA, Accept: 'application/json', ...(opts.headers || {}) },
      });
      if (res.status === 429 || res.status >= 500) {
        const ra = parseInt(res.headers.get('retry-after') || '0', 10);
        if (res.status === 429) console.warn(`  … rate-limited (429), waiting ${ra || 5 * (attempt + 1)}s`);
        throw Object.assign(new Error(`HTTP ${res.status}`), { wait: ((ra || 5 * (attempt + 1)) + 1) * 1000 });
      }
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`), { fatal: true });
      const json = await res.json();
      fs.writeFileSync(file, JSON.stringify(json));
      return json;
    } catch (e) {
      lastErr = e;
      if (e.fatal) break;
      await sleep(e.wait || 3000 * (attempt + 1));
    }
  }
  throw lastErr;
}

async function sparql(query, { retries = 5 } = {}) {
  const json = await fetchJson(
    'https://query.wikidata.org/sparql',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/sparql-results+json',
      },
      body: new URLSearchParams({ query }).toString(),
    },
    { retries, ns: 'wikidata' },
  );
  return json.results.bindings.map((b) => {
    const o = {};
    for (const [k, v] of Object.entries(b)) o[k] = v.value;
    return o;
  });
}

const qid = (uri) => (uri ? String(uri).split('/').pop() : null);

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i;
      i += 1;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

module.exports = { UA, CACHE_ROOT, sleep, isCached, fetchJson, sparql, qid, mapLimit, chunk };
