// Reads the study folder (one level up) and shows it as a website.
const http = require('http');
const fs = require('fs/promises');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(__dirname, 'public');
const PORT = process.env.PORT || 4000;
const HOST = process.argv.includes('--wifi') ? '0.0.0.0' : '127.0.0.1'; // --wifi lets other devices on your network open it
const HIDDEN = new Set(['app', 'node_modules']);
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.md': 'text/plain', '.txt': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const PAGES = new Set(['.md', '.html', '.txt']);

const fail = (code, message) => Object.assign(new Error(message), { code });

// Turns a path from the browser into a real path, and refuses anything outside the folder.
function safePath(base, rel) {
  const full = path.resolve(base, rel);
  const inside = path.relative(base, full);
  if (inside.startsWith('..') || path.isAbsolute(inside)) throw fail(403, 'Not allowed');
  if (base === ROOT && inside.split(path.sep).some(p => HIDDEN.has(p.toLowerCase()) || p.startsWith('.'))) throw fail(403, 'Not allowed');
  return full;
}

function titleOf(name, text) {
  const m = name.endsWith('.html') ? text.match(/<title>([^<]+)<\/title>/i) : name.endsWith('.md') ? text.match(/^#\s+(.+)$/m) : null;
  return m ? m[1].trim() : name.replace(/\.\w+$/, '');
}

async function readTree(dir = ROOT, rel = '') {
  const folders = [], files = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || HIDDEN.has(e.name.toLowerCase())) continue;
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) folders.push({ name: e.name, path: p, ...(await readTree(path.join(dir, e.name), p)) });
    else if (e.isFile() && PAGES.has(path.extname(e.name).toLowerCase())) {
      const text = await fs.readFile(path.join(dir, e.name), 'utf8');
      files.push({
        name: e.name, path: p, title: titleOf(e.name, text),
        done: (text.match(/^\s*- \[x\]/gim) || []).length,
        total: (text.match(/^\s*- \[[ x]\]/gim) || []).length,
        text: e.name.endsWith('.html') ? text.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ') : text,
      });
    }
  }
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
  return { folders: folders.sort(byName), files: files.sort(byName) };
}

const send = (res, code, type, body) => {
  res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
};

async function readBody(req) {
  let body = '';
  for await (const part of req) { body += part; if (body.length > 5000) throw fail(413, 'Too long'); }
  try { return JSON.parse(body); } catch { throw fail(400, 'Not valid JSON'); }
}

// Changes one "- [ ] topic" line to "- [x] topic", or back. Nothing else in the file is touched.
async function tick({ path: rel, topic, done }) {
  if (typeof rel !== 'string' || typeof topic !== 'string' || typeof done !== 'boolean') throw fail(400, 'Missing details');
  const file = safePath(ROOT, rel);
  if (path.extname(file).toLowerCase() !== '.md') throw fail(400, 'Not a Markdown file');
  const lines = (await fs.readFile(file, 'utf8')).split('\n');
  const at = lines.findIndex(l => l.match(/^\s*- \[[ x]\] (.+?)\s*$/i)?.[1] === topic);
  if (at < 0) throw fail(404, 'Topic not found');
  lines[at] = lines[at].replace(/\[[ x]\]/i, done ? '[x]' : '[ ]');
  await fs.writeFile(file, lines.join('\n'));
}
let saving = Promise.resolve(); // one save at a time

async function handle(req, res) {
  const { marked } = await import('marked');
  const url = new URL(req.url, 'http://localhost');
  const where = decodeURIComponent(url.pathname);
  if (where === '/api/tick') {
    // Asking for JSON stops other websites from sending this request.
    if (req.method !== 'POST' || !/^application\/json/.test(req.headers['content-type'] || '')) throw fail(405, 'Not allowed');
    const change = await readBody(req);
    const job = saving.then(() => tick(change));
    saving = job.catch(() => {});
    await job;
    return send(res, 200, 'application/json', '{"ok":true}');
  }
  if (where === '/api/tree') return send(res, 200, 'application/json', JSON.stringify(await readTree()));
  if (where === '/api/page') {
    const file = safePath(ROOT, url.searchParams.get('path') || '');
    if (path.extname(file).toLowerCase() !== '.md') throw fail(400, 'Not a Markdown file');
    return send(res, 200, 'text/html', marked.parse(await fs.readFile(file, 'utf8')));
  }
  const raw = where.startsWith('/raw/');
  const file = raw ? safePath(ROOT, where.slice(5)) : safePath(PUBLIC, where === '/' ? 'index.html' : where.slice(1));
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) throw fail(404, 'Not found');
  const theme = url.searchParams.get('theme');
  // Lessons are shown in the same light or dark mode as the app.
  if (raw && type === 'text/html' && /^(light|dark)$/.test(theme)) {
    return send(res, 200, type, (await fs.readFile(file, 'utf8')).replace(/<html/i, `<html data-theme="${theme}"`));
  }
  send(res, 200, type, await fs.readFile(file));
}

http.createServer((req, res) => handle(req, res).catch(err => {
  const code = err.code === 'ENOENT' || err.code === 'EISDIR' ? 404 : typeof err.code === 'number' ? err.code : err instanceof URIError ? 400 : 500;
  if (code === 500) console.error(err);
  send(res, code, 'text/plain', code === 404 ? 'Page not found' : code === 500 ? 'Something went wrong' : err.message);
})).listen(PORT, HOST, () => console.log(`Study app: http://localhost:${PORT}`));
