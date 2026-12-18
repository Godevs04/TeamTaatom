// Usage (from this folder): npm install && node build-guide.js guide.json
//                            node build-guide.js community.json
// Editorial PDF for Taatom guides: Paged.js layout in Chrome, Fraunces + Inter.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const NM = path.join(__dirname, 'node_modules');
const LOGO = path.resolve(__dirname, '../../../frontend/assets/icon-1024.png');

(async () => {
  const cfgPath = path.resolve(process.argv[2] || 'guide.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const rel = (p) => (p ? path.resolve(path.dirname(cfgPath), p) : p);
  cfg.md = rel(cfg.md); cfg.out = rel(cfg.out); cfg.previewDir = rel(cfg.previewDir);
  const { marked } = await import('marked');
  const md = path.resolve(cfg.md);
  const dir = path.dirname(md);
  let src = fs.readFileSync(md, 'utf8');
  // Title, subtitle and version line live on the cover.
  src = src.replace(/^# .*\n+### .*\n+\*Version[^\n]*\n+(---\n+)?/, '');
  src = src.replace(/\n---\n+\*©[^\n]*\n*$/, '\n');

  const slug = (t) => t.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');
  marked.use({ renderer: { heading({ tokens, depth }) {
    const text = this.parser.parseInline(tokens);
    return `<h${depth} id="s-${slug(text)}">${text}</h${depth}>\n`;
  } } });
  let body = marked.parse(src);
  body = body.replace(/<p><img src="([^"]+)" alt="([^"]*)"[^>]*>\s*(?:<\/p>\s*<p>)?<em>([\s\S]*?)<\/em><\/p>/g,
    (_, s, alt, cap) => `<figure><div class="frame"><div class="bar"><i></i><i></i><i></i><span>taatom.com</span></div><img src="${s}" alt="${alt}"></div><figcaption>${cap}</figcaption></figure>`);
  body = body.replace(/<ol>(\s*<li>(?:<strong>)?[①②③④⑤⑥⑦⑧⑨])/g, '<ol class="callouts">$1');
  body = body.replace(/[①-⑨]/g, (c) => `<span class="cn">${c.charCodeAt(0) - 0x245f}</span>`);
  body = body.replace(/<blockquote>\s*<p><strong>Meet Kavin\./, '<blockquote class="meet"><p><strong>Meet Kavin.');
  body = body.replace(/<hr>/g, '');

  const file = (p) => 'file://' + p;
  const shot = (p) => file(path.join(dir, p));
  const frame = (p, cls) => `<div class="frame ${cls}"><div class="bar"><i></i><i></i><i></i><span>taatom.com</span></div><img src="${shot(p)}"></div>`;

  // Topographic contour lines for the cover.
  let contours = '';
  for (let k = 0; k < 22; k++) {
    const y0 = 20 + k * 9.5; let d = `M -10 ${y0}`;
    for (let x = 0; x <= 230; x += 10) {
      const y = y0 + 6 * Math.sin((x + k * 13) / 23) + 3.5 * Math.sin((x * 0.7 + k * 29) / 11);
      d += ` L ${x} ${y.toFixed(2)}`;
    }
    contours += `<path d="${d}"/>`;
  }

  const cover = `
<section class="cover">
  <svg class="topo" viewBox="0 0 210 297" preserveAspectRatio="none">${contours}</svg>
  <div class="brand"><img src="${file(LOGO)}"><span>taatom</span></div>
  <div class="cover-text">
    <div class="eyebrow">${cfg.eyebrow}</div>
    <h1 class="cover-title">${cfg.coverTitle}</h1>
    <p class="cover-sub">${cfg.coverSub}</p>
    <div class="cover-meta"><span>Version 1.0</span><span class="sep">·</span><span>December 2026</span><span class="sep">·</span><span>${cfg.edition || "Web edition"}</span></div>
  </div>
  <div class="collage">
    ${frame(cfg.coverShots[0], 'back')}
    ${frame(cfg.coverShots[1], 'front')}
  </div>
</section>`;

  const back = `
<section class="backcover">
  <div class="bc-inner">
    <img src="${file(LOGO)}">
    <div class="bc-word">taatom</div>
    <p class="bc-tag">Every trip, kept as a story.</p>
    <div class="bc-links"><span>taatom.com</span><span>contact@taatom.com</span></div>
  </div>
  <p class="bc-fine">© 2026 Taatom. Screenshots show demonstration data. People and communities other than Kavin Kumar K are sample accounts.</p>
</section>`;

  const fontFace = `
@font-face { font-family: 'Fraunces'; src: url('${file(NM + '/@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2')}') format('woff2'); font-weight: 100 900; font-style: normal; }
@font-face { font-family: 'Fraunces'; src: url('${file(NM + '/@fontsource-variable/fraunces/files/fraunces-latin-full-italic.woff2')}') format('woff2'); font-weight: 100 900; font-style: italic; }
@font-face { font-family: 'Inter'; src: url('${file(NM + '/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')}') format('woff2'); font-weight: 100 900; font-style: normal; unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }
@font-face { font-family: 'Inter'; src: url('${file(NM + '/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2')}') format('woff2'); font-weight: 100 900; font-style: normal; unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF; }
@font-face { font-family: 'Inter'; src: url('${file(NM + '/@fontsource-variable/inter/files/inter-latin-wght-italic.woff2')}') format('woff2'); font-weight: 100 900; font-style: italic; }`;

  const css = `
${fontFace}
:root { --ink:#10293B; --ink2:#2A3B47; --muted:#6B7580; --teal:#0F8F7A; --blue:#1C73B4; --sand:#F6F1E7; --line:#E4DACA; --orange:#F97316; }
@page {
  size: A4; margin: 24mm 20mm 22mm 20mm;
  @top-left { content: string(part); font: 600 6.8pt/1 Inter; letter-spacing: .18em; text-transform: uppercase; color: #9AA3AB; vertical-align: bottom; padding-bottom: 5mm; }
  @top-right { content: string(chapter); font: italic 8.5pt/1 Fraunces; color: #7D8790; vertical-align: bottom; padding-bottom: 5mm; }
  @bottom-left { content: "${cfg.runningTitle}"; font: 500 6.8pt/1 Inter; letter-spacing: .14em; text-transform: uppercase; color: #9AA3AB; vertical-align: top; padding-top: 6mm; }
  @bottom-right { content: counter(page); font: 600 9pt/1 Fraunces; color: var(--ink); vertical-align: top; padding-top: 5.5mm; }
}
@page cover { margin: 0; @top-left{content:none} @top-right{content:none} @bottom-left{content:none} @bottom-right{content:none} }
@page part { margin: 0; @top-left{content:none} @top-right{content:none} @bottom-left{content:none} @bottom-right{content:none} }
@page back { margin: 0; @top-left{content:none} @top-right{content:none} @bottom-left{content:none} @bottom-right{content:none} }
@page toc { @top-left{content:none} @top-right{content:none} }

html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font: 400 9.6pt/1.62 Inter, sans-serif; color: var(--ink2); font-feature-settings: "cv11", "ss01"; hyphens: manual; }
p { margin: 0 0 2.6mm; orphans: 3; widows: 3; }
strong { color: var(--ink); font-weight: 600; }
a { color: var(--blue); text-decoration: none; }
em { font-style: italic; }
code { font: 500 8.6pt Inter; background: var(--sand); padding: .3mm 1.2mm; border-radius: 1mm; color: var(--ink); }

/* ---------- Cover ---------- */
.cover { page: cover; position: relative; width: 210mm; height: 297mm; background: var(--sand); overflow: hidden; }
.topo { position: absolute; inset: 0; width: 210mm; height: 297mm; }
.topo path { fill: none; stroke: #E6DBC6; stroke-width: .35; }
.brand { position: absolute; top: 20mm; left: 22mm; display: flex; align-items: center; gap: 3mm; }
.brand img { width: 11mm; height: 11mm; border-radius: 2.6mm; }
.brand span { font: 600 17pt/1 Fraunces; color: var(--ink); letter-spacing: .01em; font-variation-settings: "opsz" 48, "SOFT" 100; }
.cover-text { position: absolute; top: 58mm; left: 22mm; right: 24mm; }
.eyebrow { font: 600 7.6pt/1 Inter; letter-spacing: .26em; text-transform: uppercase; color: var(--teal); margin-bottom: 7mm; }
.cover-title { font: 400 44pt/1.02 Fraunces; color: var(--ink); margin: 0 0 7mm; letter-spacing: -.01em; font-variation-settings: "opsz" 144, "SOFT" 30; }
.cover-title em { font-style: italic; color: var(--teal); font-variation-settings: "opsz" 144, "SOFT" 100; }
.cover-sub { font: 400 11.5pt/1.55 Inter; color: #47555F; max-width: 128mm; margin: 0; }
.cover-meta { margin-top: 9mm; display: flex; gap: 0; font: 500 7.6pt/1 Inter; letter-spacing: .14em; text-transform: uppercase; color: #8A949C; }
.cover-meta .sep { margin: 0 3mm; color: #C2B8A6; }
.collage { position: absolute; left: 0; right: 0; bottom: 0; height: 132mm; }
.collage .frame { position: absolute; box-shadow: 0 6mm 14mm rgba(16,41,59,.18), 0 1mm 3mm rgba(16,41,59,.10); }
.collage .back { width: 168mm; right: -22mm; top: 6mm; }
.collage .front { width: 100mm; left: 16mm; top: 56mm; }
.collage .frame img { display: block; width: 100%; height: auto; }

/* ---------- Browser frame for screenshots ---------- */
.frame { background: #fff; border-radius: 2.2mm; overflow: hidden; border: .3mm solid #DCD3C3; }
.frame .bar { height: 5.2mm; background: #F3EEE4; border-bottom: .3mm solid #E2D9C8; display: flex; align-items: center; gap: 1.2mm; padding: 0 2.6mm; position: relative; }
.frame .bar i { width: 1.7mm; height: 1.7mm; border-radius: 50%; background: #D5CBB8; display: block; }
.frame .bar span { position: absolute; left: 50%; transform: translateX(-50%); font: 500 5.6pt/1 Inter; color: #8E8676; background: #FBF8F2; border: .25mm solid #E2D9C8; border-radius: 1.2mm; padding: .8mm 8mm; letter-spacing: .02em; }
.frame img { display: block; width: 100%; }

/* ---------- Contents ---------- */
.toc { page: toc; break-after: page; }
.toc .toc-head { font: 400 30pt/1 Fraunces; color: var(--ink); margin: 2mm 0 2mm; font-variation-settings: "opsz" 144; }
.toc .toc-intro { color: var(--muted); margin-bottom: 7mm; max-width: 125mm; }
.toc-part { display: flex; align-items: baseline; gap: 3mm; margin: 4.2mm 0 1.2mm; padding-bottom: 1.2mm; border-bottom: .35mm solid var(--ink); }
.toc-part .pn { font: 600 7pt/1 Inter; letter-spacing: .2em; color: var(--teal); text-transform: uppercase; width: 14mm; }
.toc-part .pt { font: 500 12pt/1.2 Fraunces; color: var(--ink); }
.toc a.toc-ch { display: flex; align-items: baseline; color: var(--ink2); font-size: 9.2pt; line-height: 1.95; }
.toc a.toc-ch .cn2 { width: 17mm; color: var(--muted); font-variant-numeric: tabular-nums; padding-left: 0; }
.toc a.toc-ch .ct { flex: 0 1 auto; }
.toc a.toc-ch .dots { flex: 1; border-bottom: .3mm dotted #C9C0B0; margin: 0 2mm; transform: translateY(-1.2mm); }
.toc a.toc-ch::after { content: target-counter(attr(href), page); font: 600 9pt Fraunces; color: var(--ink); font-variant-numeric: tabular-nums; }

/* ---------- Part openers ---------- */
.part-opener { page: part; break-before: page; break-after: page; position: relative; width: 210mm; height: 297mm; background: var(--ink); color: #EDE6D8; overflow: hidden; }
.part-opener .topo path { stroke: rgba(255,255,255,.05); }
.part-opener .p-label { position: absolute; top: 30mm; left: 24mm; font: 600 7.6pt/1 Inter; letter-spacing: .28em; text-transform: uppercase; color: #6FD3BE; }
.part-opener .p-num { position: absolute; top: 38mm; left: 21mm; font: 300 96pt/1 Fraunces; color: #EDE6D8; font-variation-settings: "opsz" 144, "SOFT" 100; letter-spacing: -.02em; }
.part-opener h1 { position: absolute; top: 82mm; left: 24mm; right: 24mm; margin: 0; font: 400 32pt/1.08 Fraunces; color: #fff; font-variation-settings: "opsz" 144; string-set: part content(text); }
.part-opener .p-blurb { position: absolute; top: 104mm; left: 24mm; width: 112mm; font: 400 10.5pt/1.6 Inter; color: rgba(237,230,216,.78); }
.part-opener .p-list { position: absolute; top: 104mm; left: 146mm; right: 18mm; margin: 0; padding: 0; list-style: none; }
.part-opener .p-list li { font: 400 8.6pt/1.35 Inter; color: rgba(237,230,216,.85); padding: 1.6mm 0; border-top: .25mm solid rgba(237,230,216,.18); display: flex; gap: 2.5mm; }
.part-opener .p-list li b { font: 600 8.6pt Fraunces; color: #6FD3BE; min-width: 5mm; }
.part-opener .p-shot { position: absolute; left: 24mm; right: -14mm; bottom: -8mm; height: 128mm; }
.part-opener .p-shot .frame { border-color: rgba(255,255,255,.12); box-shadow: 0 8mm 24mm rgba(0,0,0,.35); height: 100%; }
.part-opener .p-shot .frame img { height: calc(100% - 5.2mm); object-fit: cover; object-position: top left; }

/* ---------- Chapters ---------- */
.chap { break-before: page; margin: 0 0 7mm; padding-bottom: 5mm; border-bottom: .35mm solid var(--line); }
.chap.minor { break-before: auto; margin-top: 9mm; }
.chap .c-eyebrow { font: 600 7.2pt/1 Inter; letter-spacing: .24em; text-transform: uppercase; color: var(--teal); margin-bottom: 3.2mm; }
.chap h2 { font: 400 25pt/1.1 Fraunces; color: var(--ink); margin: 0; letter-spacing: -.005em; font-variation-settings: "opsz" 144; string-set: chapter content(text); }
h3 { font: 500 13.5pt/1.25 Fraunces; color: var(--ink); margin: 7.5mm 0 2.4mm; break-after: avoid; font-variation-settings: "opsz" 36; }
h3 + p, h3 + figure { break-before: avoid; }
h4 { font: 600 9.6pt Inter; color: var(--ink); margin: 5mm 0 1.6mm; break-after: avoid; }

/* lead paragraph after chapter header */
.chap + p { font-size: 10.6pt; line-height: 1.6; color: #34444F; }

/* ---------- Figures ---------- */
figure { margin: 3.2mm 0 6mm; break-inside: avoid; }
figure .frame { box-shadow: 0 1.6mm 5mm rgba(16,41,59,.08); }
figure img { max-height: 172mm; object-fit: contain; object-position: top; background: #fff; }
figcaption { margin-top: 2.4mm; font: italic 8.6pt/1.45 Fraunces; color: #5E6A73; padding-left: 0; }
figcaption .fl { font: 600 6.8pt/1 Inter; font-style: normal; letter-spacing: .16em; text-transform: uppercase; color: var(--teal); margin-right: 2.4mm; }

/* ---------- Callout numbers ---------- */
.cn { display: inline-flex; align-items: center; justify-content: center; width: 4.3mm; height: 4.3mm; border-radius: 1.1mm; background: var(--orange); color: #fff; font: 700 6.8pt/1 Inter; vertical-align: .15mm; margin-right: .6mm; font-style: normal; }
ol, ul { padding-left: 5.5mm; margin: 1.5mm 0 3.6mm; }
li { margin: .9mm 0; padding-left: .6mm; }
li::marker { color: var(--teal); font-weight: 600; }
ol.callouts { list-style: none; padding-left: 0; }
ol.callouts li { padding-left: 0; }

/* ---------- Tables ---------- */
table { border-collapse: collapse; width: 100%; margin: 3mm 0 6mm; font-size: 8.9pt; break-inside: avoid; }
thead th { font: 600 6.8pt/1.2 Inter; letter-spacing: .14em; text-transform: uppercase; color: var(--teal); text-align: left; padding: 0 3mm 2.2mm 0; border-bottom: .45mm solid var(--ink); }
td { padding: 2.1mm 3mm 2.1mm 0; border-bottom: .25mm solid var(--line); vertical-align: top; line-height: 1.5; }
td:first-child { color: var(--ink); width: 34%; }
tr:last-child td { border-bottom: .35mm solid #CFC4B1; }

/* ---------- Notes ---------- */
blockquote { margin: 4mm 0 5mm; padding: 3.6mm 4.5mm 3.6mm 5mm; background: var(--sand); border-left: .9mm solid var(--teal); border-radius: 0 1.6mm 1.6mm 0; break-inside: avoid; }
blockquote p { margin: 0; font-size: 9.2pt; }
blockquote p strong:first-child { color: var(--teal); }
blockquote.meet { background: #fff; border: .3mm solid var(--line); border-left: .9mm solid var(--orange); border-radius: 1.6mm; }
blockquote.meet p strong:first-child { color: var(--orange); }

/* ---------- Back cover ---------- */
.backcover { page: back; break-before: page; position: relative; width: 210mm; height: 297mm; background: var(--ink); color: #EDE6D8; }
.bc-inner { position: absolute; top: 108mm; left: 0; right: 0; text-align: center; }
.bc-inner img { width: 18mm; height: 18mm; border-radius: 4.2mm; }
.bc-word { font: 500 26pt/1 Fraunces; color: #fff; margin-top: 5mm; font-variation-settings: "opsz" 72, "SOFT" 100; }
.bc-tag { font: italic 12pt Fraunces; color: rgba(237,230,216,.75); margin-top: 3mm; }
.bc-links { margin-top: 12mm; font: 500 7.6pt Inter; letter-spacing: .2em; text-transform: uppercase; color: #6FD3BE; display: flex; justify-content: center; gap: 8mm; }
.bc-fine { position: absolute; bottom: 18mm; left: 30mm; right: 30mm; text-align: center; font: 400 7pt/1.5 Inter; color: rgba(237,230,216,.45); }
`;

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><base href="file://${dir}/"><title>${cfg.runningTitle}</title>
<style>${css}</style>
<script>window.PagedConfig = { auto: false };</script>
<script src="${file(NM + '/pagedjs/dist/paged.polyfill.js')}"></script>
</head><body>
${cover}
<main id="src">${body}</main>
${back}
<script>
const CFG = ${JSON.stringify({ parts: cfg.parts || {}, tocIntro: cfg.tocIntro, frontLabel: cfg.frontLabel || 'Introduction' })};
const SHOTDIR = ${JSON.stringify('file://' + dir + '/')};
(function () {
  const src = document.getElementById('src');
  const kids = Array.from(src.children);
  const parts = []; const front = { title: null, chapters: [] };
  let cur = front, chap = null, fig = 0;
  const frameHTML = (p) => '<div class="frame"><div class="bar"><i></i><i></i><i></i><span>taatom.com</span></div><img src="' + SHOTDIR + p + '"></div>';
  const topo = document.querySelector('.cover .topo').outerHTML;
  for (const el of kids) {
    if (el.tagName === 'H1') {
      const t = el.textContent.trim();
      const m = t.match(/^Part\\s+(\\d+)\\s*·\\s*(.*)$/);
      const num = m ? m[1].padStart(2, '0') : 'A';
      const title = m ? m[2] : t;
      const conf = CFG.parts[num] || {};
      const sec = document.createElement('section'); sec.className = 'part-opener';
      sec.innerHTML = topo + '<div class="p-label">' + (m ? 'Part' : 'Reference') + '</div><div class="p-num">' + num + '</div><h1>' + title + '</h1>'
        + '<div class="p-blurb"></div><ul class="p-list"></ul>' + (conf.shot ? '<div class="p-shot">' + frameHTML(conf.shot) + '</div>' : '');
      let blurb = conf.blurb;
      if (!blurb && el.nextElementSibling && el.nextElementSibling.tagName === 'P') { blurb = el.nextElementSibling.innerHTML; el.nextElementSibling.remove(); }
      sec.querySelector('.p-blurb').innerHTML = blurb || '';
      el.replaceWith(sec);
      cur = { num, title, sec, chapters: [] }; parts.push(cur); chap = null;
      continue;
    }
    if (el.tagName === 'H2') {
      const t = el.textContent.trim();
      const m = t.match(/^(\\d+)\\.\\s+(.*)$/);
      const head = document.createElement('header'); head.className = 'chap';
      const minor = false;
      if (minor) head.classList.add('minor');
      const eyebrow = m ? 'Chapter ' + m[1].padStart(2, '0') : (cur.num === 'A' ? 'Appendix' : CFG.frontLabel);
      const h2 = document.createElement('h2'); h2.id = el.id; h2.innerHTML = m ? m[2] : el.innerHTML;
      head.innerHTML = '<div class="c-eyebrow">' + eyebrow + '</div>';
      head.appendChild(h2);
      el.replaceWith(head);
      chap = m ? m[1] : null; fig = 0;
      cur.chapters.push({ id: el.id, num: m ? m[1] : '', title: h2.textContent });
      continue;
    }
    if (el.tagName === 'FIGURE') {
      fig++;
      const cap = el.querySelector('figcaption');
      if (cap) cap.insertAdjacentHTML('afterbegin', '<span class="fl">' + (chap ? 'Fig. ' + chap + '.' + fig : 'Fig. ' + fig) + '</span>');
    }
  }
  for (const p of parts) {
    p.sec.querySelector('.p-list').innerHTML = p.chapters.map(c => '<li><b>' + (c.num || '·') + '</b><span>' + c.title + '</span></li>').join('');
  }
  // Contents
  const toc = document.createElement('section'); toc.className = 'toc';
  const row = (c) => '<a class="toc-ch" href="#' + c.id + '"><span class="cn2">' + (c.num ? c.num.padStart(2, '0') : '') + '</span><span class="ct">' + c.title + '</span><span class="dots"></span></a>';
  let h = '<div class="toc-head">Contents</div><p class="toc-intro">' + (CFG.tocIntro || '') + '</p>';
  if (front.chapters.length) h += front.chapters.map(row).join('');
  for (const p of parts) {
    h += '<div class="toc-part"><span class="pn">' + (p.num === 'A' ? 'Ref.' : 'Part ' + p.num) + '</span><span class="pt">' + p.title + '</span></div>';
    h += p.chapters.map(row).join('');
  }
  toc.innerHTML = h;
  src.insertBefore(toc, src.firstChild);
  // The first front-matter chapter should not force an extra blank page after contents.
  const firstChap = src.querySelector('.chap'); if (firstChap && !parts.length) {}
  window.PagedPolyfill.preview().then((f) => { window.__pagedDone = true; }).catch((e) => { window.__pagedErr = String(e && e.stack || e); window.__pagedDone = true; });
})();
</script>
</body></html>`;

  const tmp = path.join(require('os').tmpdir(), 'taatom-' + path.basename(cfg.out, '.pdf') + '.html');
  fs.writeFileSync(tmp, html);
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message)); p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.type(), m.text().slice(0, 300)); });
  await p.goto(file(tmp), { waitUntil: 'load' });
  await p.waitForFunction(() => window.__pagedDone === true, null, { timeout: 300000 });
  const perr = await p.evaluate(() => window.__pagedErr); if (perr) console.log('PAGED ERROR', perr);
  const pages = await p.evaluate(() => document.querySelectorAll('.pagedjs_page').length);
  const sparse = await p.evaluate(() => Array.from(document.querySelectorAll('.pagedjs_page')).map((pg, i) => {
    const c = pg.querySelector('.pagedjs_page_content'); const t = (c ? c.innerText : '').replace(/\s+/g, ' ').trim();
    return { n: i + 1, len: t.length, imgs: c ? c.querySelectorAll('img').length : 0, head: t.slice(0, 50) };
  }).filter((x) => x.len < 160 && x.imgs === 0));
  console.log('sparse pages:', JSON.stringify(sparse));
  if (cfg.previewDir) {
    fs.mkdirSync(cfg.previewDir, { recursive: true });
    const want = cfg.previewPages || [];
    for (const n of want) {
      const el = await p.$(`.pagedjs_page:nth-of-type(${n})`);
      if (el) await el.screenshot({ path: path.join(cfg.previewDir, `p${String(n).padStart(3, '0')}.png`) });
    }
  }
  await p.pdf({ path: cfg.out, preferCSSPageSize: true, printBackground: true });
  await b.close();
  console.log('pages', pages, 'wrote', cfg.out, (fs.statSync(cfg.out).size / 1e6).toFixed(1) + ' MB');
})();
