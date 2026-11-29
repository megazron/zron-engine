// Turns docs/*.md into site pages (public/docs/*.html) with the site's layout. A small Markdown subset
// is enough for these docs: headings, paragraphs, lists, code, tables, quotes, links, bold, inline code.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

const root = join(dirname(new URL(import.meta.url).pathname), '..');
const src = join(root, 'docs');
const out = join(root, 'public', 'docs');
mkdirSync(out, { recursive: true });

const ORDER = [
  ['Start', ['index', 'getting-started', 'editor', 'text-to-game', 'examples', 'ecs']],
  ['Status', ['parity']],
  ['Guides', ['2d', 'game-shell', 'rendering', 'terrain', 'materials', 'lod', 'physics', 'animation', 'animation-graph', 'navigation', 'particles', 'audio', 'input', 'assets', 'prewarm', 'saves', 'scripting', 'performance', 'cli']]
];
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(`<code>${esc(c)}</code>`); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[+i]);
}
export function md(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  let html = '', i = 0, title = '';
  const toc = [];
  while (i < lines.length) {
    const l = lines[i];
    if (l.startsWith('```')) {
      const lang = l.slice(3).trim();
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      i++;
      html += `<pre><code class="lang-${lang}">${esc(buf.join('\n'))}</code></pre>\n`;
      continue;
    }
    const hm = l.match(/^(#{1,4}) (.*)$/);
    if (hm) {
      const n = hm[1].length, t = inline(hm[2]);
      if (n === 1 && !title) title = hm[2].replace(/`/g, '');
      const id = slug(hm[2]);
      if (n === 2) toc.push([id, hm[2]]);
      html += `<h${n} id="${id}">${t}</h${n}>\n`;
      i++;
      continue;
    }
    if (l.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      html += '<table><thead><tr>' + cells(rows[0]).map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>';
      for (const r of rows.slice(2)) html += '<tr>' + cells(r).map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>';
      html += '</tbody></table>\n';
      continue;
    }
    if (/^(\s*)([-*]|\d+\.) /.test(l)) {
      const ordered = /^\s*\d+\./.test(l);
      html += ordered ? '<ol>' : '<ul>';
      while (i < lines.length && /^(\s*)([-*]|\d+\.) /.test(lines[i])) {
        html += `<li>${inline(lines[i].replace(/^(\s*)([-*]|\d+\.) /, ''))}</li>`;
        i++;
      }
      html += ordered ? '</ol>\n' : '</ul>\n';
      continue;
    }
    if (l.startsWith('> ')) {
      const buf = [];
      while (i < lines.length && lines[i].startsWith('> ')) buf.push(lines[i++].slice(2));
      html += `<blockquote><p>${inline(buf.join(' '))}</p></blockquote>\n`;
      continue;
    }
    if (!l.trim()) { i++; continue; }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#|```|\||> |\s*([-*]|\d+\.) )/.test(lines[i])) buf.push(lines[i++]);
    html += `<p>${inline(buf.join(' '))}</p>\n`;
  }
  return { html, title, toc };
}

// search index: one entry per section (page title, heading, anchor, plain text)
function sections(text, page, title) {
  const out = [];
  let cur = { page, title, head: title, id: '', text: '' };
  let code = false;
  for (const l of text.replace(/\r/g, '').split('\n')) {
    if (l.startsWith('```')) { code = !code; continue; }
    const hm = !code && l.match(/^(#{2,3}) (.*)$/);
    if (hm) { out.push(cur); cur = { page, title, head: hm[2].replace(/`/g, ''), id: slug(hm[2]), text: '' }; continue; }
    if (l.startsWith('# ')) continue;
    cur.text += ' ' + l.replace(/[`*|>#]/g, ' ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  }
  out.push(cur);
  return out.map((x) => ({ ...x, text: x.text.replace(/\s+/g, ' ').trim().slice(0, 1200) })).filter((x) => x.text || x.id);
}
const SEARCH_JS = `// docs search: a small index built from the Markdown, matched in the page (no server, no service)
(() => {
  const box = document.getElementById('dsearch'), list = document.getElementById('dresults');
  if (!box || !list) return;
  let idx = null;
  const load = () => idx || (idx = fetch('search.json').then((r) => r.json()));
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const run = async () => {
    const q = box.value.trim().toLowerCase();
    if (q.length < 2) { list.innerHTML = ''; list.hidden = true; return; }
    const words = q.split(/\\s+/).filter(Boolean);
    const all = await load();
    const hits = [];
    for (const e of all) {
      const h = e.head.toLowerCase(), t = e.text.toLowerCase(), pt = e.title.toLowerCase();
      let score = 0, ok = true;
      for (const w of words) {
        const s = (h.includes(w) ? 6 : 0) + (pt.includes(w) ? 3 : 0) + (t.includes(w) ? 1 + Math.min(3, t.split(w).length - 2) * 0.3 : 0);
        if (!s) { ok = false; break; }
        score += s;
      }
      if (ok) hits.push([score, e]);
    }
    hits.sort((a, b) => b[0] - a[0]);
    list.hidden = false;
    list.innerHTML = hits.length ? hits.slice(0, 12).map(([, e]) => {
      const t = e.text.toLowerCase(), i = Math.max(0, t.indexOf(words[0]) - 40);
      const snip = (i > 0 ? '... ' : '') + e.text.slice(i, i + 120) + '...';
      return '<a href="' + e.page + '.html' + (e.id ? '#' + e.id : '') + '"><b>' + esc(e.head) + '</b><small>' + esc(e.title) + '</small><span>' + esc(snip) + '</span></a>';
    }).join('') : '<p>Nothing found.</p>';
  };
  box.addEventListener('input', run);
  box.addEventListener('focus', load, { once: true });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const a = list.querySelector('a'); if (a) location.href = a.href; } if (e.key === 'Escape') { box.value = ''; run(); } });
  document.addEventListener('keydown', (e) => { if (e.key === '/' && document.activeElement !== box) { e.preventDefault(); box.focus(); } });
})();
`;

const pages = readdirSync(src).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
const titles = Object.fromEntries(pages.map((p) => [p, md(readFileSync(join(src, p + '.md'), 'utf8')).title]));
for (const p of pages) {
  const { html, title } = md(readFileSync(join(src, p + '.md'), 'utf8'));
  const nav = ORDER.map(([h, list]) => `<h4>${h}</h4>` + list.filter((x) => pages.includes(x)).map((x) => `<a href="${x}.html"${x === p ? ' class="on"' : ''}>${x === 'index' ? 'Overview' : esc(titles[x])}</a>`).join('')).join('') + '<h4>Reference</h4><a href="../api/index.html">API reference</a><a href="https://github.com/megazron/zron-engine">Source on GitHub</a>';
  writeFileSync(join(out, p + '.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)} · Zron Engine docs</title><link rel="icon" href="../brand/favicon.svg" type="image/svg+xml" />
<link rel="stylesheet" href="../site.css" /></head>
<body>
<nav class="top"><div class="wrap"><a class="logo" href="../index.html"><img src="../brand/logo-dark.svg" alt="Zron Engine" /></a>
<div class="links"><a href="../index.html#features">Features</a><a href="../index.html#samples">Samples</a><a href="index.html" class="on">Docs</a><a href="../api/index.html" class="hide-sm">API</a><a href="https://github.com/megazron/zron-engine">GitHub</a></div>
<a class="btn sm primary" href="../editor/index.html">Open the editor</a></div></nav>
<div class="docs"><aside><input id="dsearch" type="search" placeholder="Search the docs ( / )" aria-label="Search the docs" autocomplete="off" /><div id="dresults" hidden></div>${nav}</aside><article class="doc">${html}</article></div>
<script src="search.js"></script>
</body></html>
`);
}
writeFileSync(join(out, 'search.json'), JSON.stringify(pages.flatMap((p) => sections(readFileSync(join(src, p + '.md'), 'utf8'), p, p === 'index' ? 'Overview' : titles[p]))));
writeFileSync(join(out, 'search.js'), SEARCH_JS);
// the docs pages are plain HTML, so they need the site stylesheet as a file next to them
writeFileSync(join(root, 'public', 'site.css'), readFileSync(join(root, 'site', 'site.css')));
console.log(`docs: ${pages.length} pages`);
// the published game spec schema (kept in schema/, checked by the unit tests)
writeFileSync(join(root, 'public', 'game-spec.schema.json'), readFileSync(join(root, 'schema', 'game-spec.schema.json')));
