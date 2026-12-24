const $ = s => document.querySelector(s);
const root = document.documentElement;
const phone = matchMedia('(max-width:860px)');
let tree = { folders: [], files: [] };
let ticket = 0;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const link = p => '#/' + p.split('/').map(encodeURIComponent).join('/');
const raw = p => '/raw/' + link(p).slice(2);
const current = () => { try { return decodeURIComponent(location.hash.replace(/^#\/?/, '')); } catch { return ''; } };
const all = t => [...t.files, ...t.folders.flatMap(all)];
const ext = p => p.split('.').pop().toLowerCase();
const sum = files => ({ done: files.reduce((s, f) => s + f.done, 0), total: files.reduce((s, f) => s + f.total, 0) });
const load = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const save = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} };

// Folders follow the order of the links in index.md; the rest come after, by name.
function inOrder(t) {
  const index = t.files.find(f => f.name === 'index.md')?.text || '';
  const place = d => { const i = index.indexOf(`](${d.name}/`); return i < 0 ? index.length : i; };
  return { ...t, folders: t.folders.map(inOrder).sort((a, b) => place(a) - place(b)) };
}

/* ---------- side menu ---------- */

const opened = load('menu') || {}; // which folders you opened or closed

// A short piece of the page around the search word.
function snippet(text, words) {
  const clean = text.replace(/- \[[ x]\]|[#*`]/gi, ' ').replace(/\s+/g, ' '), at = clean.toLowerCase().indexOf(words);
  if (at < 0) return '';
  const from = Math.max(0, at - 30), end = at + words.length;
  return el('small', {}, (from ? '…' : '') + clean.slice(from, at), el('mark', { textContent: clean.slice(at, end) }), clean.slice(end, end + 50) + '…');
}

function drawNav() {
  const words = $('#find').value.trim().toLowerCase(), now = current();
  const build = (t, names) => {
    const items = t.files.filter(f => !words || `${names} ${f.title} ${f.text}`.toLowerCase().includes(words)).map(f => {
      const a = el('a', { href: link(f.path) }, f.title);
      if (words) a.append(snippet(f.text, words));
      if (f.path === now) a.setAttribute('aria-current', 'page');
      return a;
    });
    for (const d of t.folders) {
      const inside = build(d, `${names} ${d.name}`);
      if (words && !inside.length) continue;
      const n = sum(all(d)), head = el('summary', {}, el('b', { textContent: d.name }));
      if (n.total) head.append(el('span', { textContent: `${n.done}/${n.total}` }));
      const box = el('details', {}, head, ...(inside.length ? inside : [el('p', { textContent: 'Empty for now' })]));
      box.open = !!words || (opened[d.path] ?? now.startsWith(d.path + '/'));
      head.onclick = () => { if (!words) { opened[d.path] = !box.open; save('menu', opened); } };
      items.push(box);
    }
    return items;
  };
  let items;
  if (onlyToday() && !words) {
    const plan = makePlan(), day = plan.days[plan.now] || [];
    const row = (route, text, done) => {
      const a = el('a', { href: link(route), className: done ? 'ticked' : '' }, text);
      if (route === now) a.setAttribute('aria-current', 'page');
      return a;
    };
    items = [row(PLAN, 'My 3-month plan'), el('h2', { textContent: day.length ? `Today: day ${plan.now + 1}` : 'All days are done' }), ...day.map(t => row(t.subject === 'Review' ? PLAN : t.route, t.label, t.done))];
  } else items = build(tree, '');
  $('#nav').replaceChildren(...(items.length ? items : [el('p', { textContent: 'Nothing found' })]));
  const n = sum(tree.folders.flatMap(all)); // review days are not topics
  $('#stats').textContent = `${n.done} of ${n.total} topics done`;
}

/* ---------- daily plan ---------- */

const onlyToday = () => load('only-today') !== false; // on until you turn it off
const PLAN = 'plan.md', PER_DAY = 3, REVIEW_EVERY = 12;
let toastTimer;
function toast(text) {
  $('#toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 6000);
}

const topicsIn = f => {
  let part = '';
  return f.text.split('\n').flatMap(l => {
    part = l.match(/^###? (.+)/)?.[1] || part;
    const m = l.match(/^\s*- \[([ x])\] (.+?)\s*$/i);
    if (!m) return [];
    // A topic with a lesson is written as a link: - [ ] [Topic](lesson.html)
    const [, label, lesson] = m[2].match(/^\[(.+)\]\(([^)]+)\)$/) || [, m[2]];
    const dir = f.path.split('/').slice(0, -1);
    return [{ path: f.path, topic: m[2], label, lesson: lesson && [...dir, lesson].join('/'), route: `topic/${f.path}/${label}`, done: m[1] !== ' ', part, subject: dir.join(' / ') }];
  });
};

// Biology and electronics wait until this many topics of another subject are in the plan:
// biology needs atoms, water and ions; electronics needs the electricity basics.
const WAIT = { biology: ['chemistry', 8], electronics: ['physics', 8] };

// Levels 1 and 2 are mixed, up to 3 different subjects a day. Level 3 goes one subject at a time.
function studyDays() {
  const early = t => !/^Level 3/.test(t.part) || t.path.startsWith('electronics/electron/'); // analog and digital need diodes and transistors
  const rank = t => /^Level 1/.test(t.part) ? 1 : /^Organs/.test(t.part) ? 2 : 3;
  const subjects = tree.folders.map(d => {
    const topics = d.folders.length ? [d, ...d.folders].flatMap(x => x.files).flatMap(topicsIn) : all(d).flatMap(topicsIn).sort((a, b) => rank(a) - rank(b));
    return { name: d.name, first: topics.filter(early), last: topics.filter(t => !early(t)), used: 0 };
  });
  const left = s => s.first.length - s.used;
  const ready = s => { const [name, n] = WAIT[s.name] || []; const other = subjects.find(x => x.name === name); return !other || other.used >= Math.min(n, other.first.length); };
  const days = [];
  while (subjects.some(left)) {
    const open = subjects.filter(s => left(s) && ready(s));
    // Take the subjects that are furthest behind; near the end, fill the day from what is left.
    const pick = open.sort((a, b) => left(b) / b.first.length - left(a) / a.first.length).slice(0, PER_DAY);
    const day = pick.map(s => s.first[s.used++]);
    while (day.length < PER_DAY && pick.some(left)) { const s = pick.reduce((a, b) => left(b) > left(a) ? b : a); day.push(s.first[s.used++]); }
    days.push(day);
  }
  const rest = [...days.pop() || []];
  const tail = [...(rest.length < PER_DAY ? rest : []), ...subjects.flatMap(s => s.last)];
  if (rest.length === PER_DAY) days.push(rest);
  for (let i = 0; i < tail.length; i += PER_DAY) days.push(tail.slice(i, i + PER_DAY));
  return days;
}

function makePlan() {
  const study = studyDays();
  const reviews = tree.files.filter(f => f.path === PLAN).flatMap(topicsIn).map(t => ({ ...t, subject: 'Review' }));
  const days = [];
  study.forEach((day, i) => {
    days.push(day);
    if (((i + 1) % REVIEW_EVERY === 0 || i === study.length - 1) && reviews.length) days.push([reviews.shift()]);
  });
  const open = days.findIndex(d => d.some(t => !t.done));
  return { days, now: open < 0 ? days.length : open };
}

async function setDone(t, done, box) {
  const before = makePlan().now;
  let error = '';
  box.disabled = true;
  try {
    const r = await fetch('/api/tick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: t.path, topic: t.topic, done }) });
    if (!r.ok) throw new Error(await r.text());
  } catch (e) { error = `Could not save. Restart the app and try again. (${e.message})`; }
  await show(true);
  const now = makePlan().now;
  box.disabled = false;
  if (error) toast(error);
  else if (now > before) toast(now === makePlan().days.length ? 'You finished the whole plan!' : `Day ${before + 1} is done. Day ${now + 1} is open.`);
}

function dayBox(plan, i) {
  const day = plan.days[i], state = i < plan.now ? 'Done' : 'Today';
  return el('section', { className: `day ${state.toLowerCase()}` },
    el('h3', {}, `Day ${i + 1}`, el('span', { textContent: state })),
    ...day.map(t => {
      const box = el('input', { type: 'checkbox', checked: t.done });
      box.setAttribute('role', 'switch');
      box.setAttribute('aria-label', `Done: ${t.label}`);
      box.onchange = () => setDone(t, box.checked, box);
      const name = [el('small', { textContent: t.subject }), t.label];
      return el('div', { className: 'topic' }, t.subject === 'Review' ? el('span', {}, ...name) : el('a', { href: link(t.route) }, ...name), box);
    }));
}

function today(plan) {
  const total = plan.days.length, bar = el('i', { className: 'bar' });
  bar.style.setProperty('--p', `${total ? plan.now / total * 100 : 0}%`);
  const done = plan.now === total;
  return [el('p', { textContent: done ? `All ${total} days are done.` : `Day ${plan.now + 1} of ${total}. Turn on every switch to open the next day.` }), bar, ...(done ? [] : [dayBox(plan, plan.now)])];
}

// Today, then the days you have finished. Days to come stay hidden.
function planPage(title) {
  const plan = makePlan(), past = plan.days.slice(0, plan.now).map((_, i) => dayBox(plan, i)).reverse();
  return thread(title, '', el('div', { className: 'post' }, ...today(plan), ...(past.length ? [el('h2', { textContent: 'Finished days' }), ...past] : [])));
}

/* ---------- pages ---------- */

// The title is the "question" bubble; the page is the "answer" below it.
const thread = (title, crumb, post) => el('div', { className: 'thread' },
  el('div', { className: 'msg-user' }, crumb ? el('span', { textContent: crumb }) : '', el('h1', { className: 'bubble', textContent: title })), post);

function home() {
  const plan = makePlan();
  return thread('What do I study today?', '', el('div', { className: 'post' }, ...today(plan),
    plan.now ? el('p', {}, el('a', { href: link(PLAN), textContent: 'See finished days' })) : ''));
}

async function notes(p) {
  const r = await fetch('/api/page?path=' + encodeURIComponent(p));
  if (!r.ok) throw new Error(await r.text());
  const post = el('div', { className: 'post', innerHTML: await r.text() });
  if (post.firstElementChild?.tagName === 'H1') post.firstElementChild.remove(); // already in the bubble
  // Links between notes open inside the app; pictures load from the note's own folder.
  const base = new URL(raw(p), location.origin);
  post.querySelectorAll('a[href]').forEach(a => {
    const u = new URL(a.getAttribute('href'), base);
    if (u.origin !== location.origin) { a.target = '_blank'; a.rel = 'noopener'; }
    else if (/\.(md|html|txt)$/i.test(u.pathname)) a.href = '#/' + u.pathname.replace(/^\/raw\//, '');
  });
  post.querySelectorAll('img[src]').forEach(i => { i.src = new URL(i.getAttribute('src'), base); });
  return post;
}

const ARROW = { prev: 'M19 12H5M11 6l-6 6 6 6', next: 'M5 12h14M13 6l6 6-6 6' };
function drawPager(p) {
  let files = all(tree);
  if (onlyToday() || p.startsWith('topic/')) {
    // Move through the topics of one day: the day this chapter is in, or today.
    const plan = makePlan(), day = plan.days.find(d => d.some(t => t.route === p)) || plan.days[plan.now] || [];
    const chapters = day.filter(t => t.subject !== 'Review').map(t => ({ path: t.route, title: t.label }));
    if (!p || p === PLAN || chapters.some(c => c.path === p)) files = chapters;
  }
  const i = files.findIndex(f => f.path === p), next = files[i + 1];
  const arrow = (kind, href, label) => {
    const n = el(href == null ? 'i' : 'a', { className: kind, innerHTML: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ARROW[kind]}"/></svg>` });
    if (href != null) { n.href = href; n.title = label; n.setAttribute('aria-label', label); }
    return n;
  };
  const prev = i > 0 ? files[i - 1] : null;
  $('#pager').replaceChildren(
    arrow('prev', prev ? link(prev.path) : i === 0 ? '#' : null, `Previous: ${prev ? prev.title : 'Home'}`),
    el('p', {}, ...(next ? ['Next: ', el('b', { textContent: next.title })] : [p.startsWith('topic/') ? 'Last chapter of this day' : 'This is the last page'])),
    arrow('next', next ? link(next.path) : null, `Next: ${next?.title}`));
}

// A chapter shows its lesson, or your notes from the "Done" part, or says there is no lesson yet.
async function chapter(t) {
  if (t.lesson && ext(t.lesson) === 'html') return el('iframe', { src: `${raw(t.lesson)}?theme=${root.dataset.theme}`, title: t.label, sandbox: 'allow-scripts' });
  if (t.lesson) return thread(t.label, t.subject, await notes(t.lesson));
  const post = el('div', { className: 'post' }), page = await notes(t.path);
  const head = [...page.querySelectorAll('h3')].find(h => h.textContent.endsWith(': ' + t.label));
  for (let n = head?.nextElementSibling; n && !/^H[1-3]$/.test(n.tagName);) { const after = n.nextElementSibling; post.append(n); n = after; }
  if (!post.children.length) post.append(el('p', { textContent: 'This lesson is not written yet.' }), el('p', { textContent: 'Ask Claude to write it, and it will open here.' }));
  return thread(t.label, t.subject, post);
}

async function show(stay = false) {
  const mine = ++ticket, p = current(), folders = p.split('/').slice(0, -1);
  let crumb = folders.join(' / ');
  let page, topic, title = 'Study';
  try {
    const r = await fetch('/api/tree');
    if (!r.ok) throw new Error(await r.text());
    tree = inOrder(await r.json());
    const file = all(tree).find(f => f.path === p);
    topic = p.startsWith('topic/') ? tree.folders.flatMap(all).flatMap(topicsIn).find(t => t.route === p) : null;
    if (p && !file && !topic) throw new Error('Page not found');
    if (file) title = file.title;
    if (topic) { title = topic.label; crumb = topic.subject; }
    if (!p) page = home();
    else if (topic) page = await chapter(topic);
    else if (p === PLAN) page = planPage(title);
    else if (ext(p) === 'html') page = el('iframe', { src: `${raw(p)}?theme=${root.dataset.theme}`, title, sandbox: 'allow-scripts' });
    else page = thread(title, crumb, ext(p) === 'md' ? await notes(p) : el('div', { className: 'post' }, el('pre', { className: 'text', textContent: file.text })));
  } catch (e) {
    page = thread('Could not open this page', '', el('div', { className: 'post' }, el('p', { textContent: e.message })));
  }
  if (mine !== ticket) return;
  document.title = title;
  $('#crumb').textContent = crumb;
  $('#done-box').hidden = !topic;
  if (topic) { $('#done').checked = topic.done; $('#done').onchange = () => setDone(topic, $('#done').checked, $('#done')); }
  // Keep a running lesson as it is when only a switch changed.
  if (!(stay && topic?.lesson && $('iframe'))) $('#view').replaceChildren(page);
  if (!stay) scrollTo(0, 0);
  folders.forEach((_, i, parts) => { delete opened[parts.slice(0, i + 1).join('/')]; }); // open the folders holding this page
  drawNav();
  drawPager(p);
}

/* ---------- buttons ---------- */

const closeMenu = () => document.body.classList.remove('nav-open');
document.querySelectorAll('.side-toggle').forEach(b => { b.onclick = () => document.body.classList.toggle(phone.matches ? 'nav-open' : 'side-closed'); });
$('.nav-overlay').onclick = closeMenu;
$('#find').oninput = drawNav;
addEventListener('hashchange', () => { closeMenu(); show(); });

$('#only').checked = onlyToday();
$('#only').onchange = () => { save('only-today', $('#only').checked); drawNav(); drawPager(current()); };

const nameTheme = () => { const t = `Switch to ${root.dataset.theme === 'dark' ? 'light' : 'dark'} mode`; $('#theme').title = t; $('#theme').setAttribute('aria-label', t); };
$('#theme').onclick = () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('study-theme', root.dataset.theme); } catch {}
  nameTheme();
  const frame = $('iframe');
  if (frame) frame.src = `${new URL(frame.src).pathname}?theme=${root.dataset.theme}`;
};
nameTheme();

const grip = $('.side-resize');
const setWidth = px => { const w = Math.min(560, Math.max(220, px)); root.style.setProperty('--side-w', w + 'px'); return w; };
if (load('side-w')) setWidth(load('side-w'));
grip.onpointerdown = e => { grip.setPointerCapture(e.pointerId); document.body.classList.add('resizing'); };
grip.onpointermove = e => { if (grip.hasPointerCapture(e.pointerId)) save('side-w', setWidth(e.clientX)); };
grip.onpointerup = grip.onpointercancel = () => document.body.classList.remove('resizing');
grip.ondblclick = () => save('side-w', setWidth(260));

show();
