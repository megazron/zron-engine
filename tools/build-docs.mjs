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
  ['Guides', ['2d', 'game-shell', 'rendering', 'physics', 'animation', 'audio', 'input', 'assets', 'prewarm', 'saves', 'scripting', 'performance', 'cli']],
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
<div class="docs"><aside>${nav}</aside><article class="doc">${html}</article></div>
</body></html>
`);
}
// the docs pages are plain HTML, so they need the site stylesheet as a file next to them
writeFileSync(join(root, 'public', 'site.css'), readFileSync(join(root, 'site', 'site.css')));
console.log(`docs: ${pages.length} pages`);
// the published game spec schema (kept in schema/, checked by the unit tests)
writeFileSync(join(root, 'public', 'game-spec.schema.json'), readFileSync(join(root, 'schema', 'game-spec.schema.json')));
