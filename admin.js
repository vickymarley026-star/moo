import { store } from '../assets/store.js';
import { BLOCKS, COMMON_FIELDS, renderBlock, newBlock, applyTheme, esc } from '../assets/blocks.js';
import * as GH from './github.js';
import * as AI from './ai.js';

/* ============================================================
   State
   ============================================================ */
const DRAFT_KEY = 'pc:draft';
const TPL_KEY = 'pc:templates';
const state = {
  site: null,
  pages: {},          // slug -> page
  current: 'home',
  selected: null,     // block id
  device: 'desktop',
  dirtyPages: new Set(),
  siteDirty: false,
  deleted: new Set(), // slugs removed since last publish
};
const undoStack = [];
const redoStack = [];
const mediaCache = {}; // repo path -> object URL, so fresh uploads preview instantly

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const icons = () => window.lucide?.createIcons({ attrs: { 'aria-hidden': 'true' } });
const page = () => state.pages[state.current];
const findBlock = (id) => page()?.blocks.find((b) => b.id === id);
const slugify = (s) => String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'page';
const clone = (o) => JSON.parse(JSON.stringify(o));

/* ============================================================
   Persistence & history
   ============================================================ */
function saveDraft() {
  store.set(DRAFT_KEY, JSON.stringify({
    site: state.site, pages: state.pages, current: state.current,
    dirtyPages: [...state.dirtyPages], siteDirty: state.siteDirty, deleted: [...state.deleted],
  }));
  renderStatus();
}
function snapshot() { return JSON.stringify({ site: state.site, pages: state.pages, current: state.current }); }
function pushHistory() {
  undoStack.push(snapshot());
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
}
function restore(snap) {
  const s = JSON.parse(snap);
  // Mark everything that differs as dirty
  for (const slug of new Set([...Object.keys(s.pages), ...Object.keys(state.pages)])) {
    if (JSON.stringify(s.pages[slug]) !== JSON.stringify(state.pages[slug])) state.dirtyPages.add(slug);
  }
  if (JSON.stringify(s.site) !== JSON.stringify(state.site)) state.siteDirty = true;
  state.site = s.site; state.pages = s.pages;
  state.current = s.pages[s.current] ? s.current : Object.keys(s.pages)[0];
  if (!findBlock(state.selected)) state.selected = null;
  saveDraft(); renderAll();
}
function undo() { if (!undoStack.length) return; redoStack.push(snapshot()); restore(undoStack.pop()); }
function redo() { if (!redoStack.length) return; undoStack.push(snapshot()); restore(redoStack.pop()); }

/** Apply a change to the current page with undo + dirty tracking */
function mutatePage(fn, { render = 'canvas' } = {}) {
  pushHistory();
  fn(page());
  state.dirtyPages.add(state.current);
  saveDraft();
  if (render === 'canvas') { renderCanvas(); renderInspector(); }
  else if (render === 'all') renderAll();
}
function mutateSite(fn, { render = 'all' } = {}) {
  pushHistory();
  fn(state.site);
  state.siteDirty = true;
  saveDraft();
  if (render === 'all') renderAll();
}

async function loadInitial() {
  const draft = JSON.parse(store.get(DRAFT_KEY) || 'null');
  if (draft?.site && draft?.pages) {
    Object.assign(state, {
      site: draft.site, pages: draft.pages, current: draft.pages[draft.current] ? draft.current : Object.keys(draft.pages)[0],
      dirtyPages: new Set(draft.dirtyPages || []), siteDirty: !!draft.siteDirty, deleted: new Set(draft.deleted || []),
    });
    return;
  }
  await loadFromFiles();
}
async function loadFromFiles() {
  const get = (p) => fetch(`../${p}?v=${Date.now()}`).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
  try {
    state.site = await get('content/site.json');
  } catch {
    state.site = { name: 'My Site', tagline: '', home: 'home', theme: {}, pages: [{ slug: 'home', title: 'Home', inNav: true }] };
  }
  state.pages = {};
  await Promise.all((state.site.pages || []).map(async (p) => {
    try { state.pages[p.slug] = await get(`content/pages/${p.slug}.json`); }
    catch { state.pages[p.slug] = { slug: p.slug, title: p.title, description: '', blocks: [] }; }
  }));
  if (!Object.keys(state.pages).length) state.pages.home = { slug: 'home', title: 'Home', description: '', blocks: [] };
  state.current = state.site.home && state.pages[state.site.home] ? state.site.home : Object.keys(state.pages)[0];
  state.dirtyPages.clear(); state.siteDirty = false; state.deleted.clear();
}

/* ============================================================
   Rendering
   ============================================================ */
function fixPaths(html) {
  return html.replace(/(src=")(content\/[^"]+)"/g, (_, a, path) => `${a}${mediaCache[path] || '../' + path}"`);
}

function blockHTML(b) {
  const def = BLOCKS[b.type];
  return `<div class="ed-block ${state.selected === b.id ? 'selected' : ''}" data-id="${b.id}">
    <div class="ed-toolbar">
      <span class="lbl" title="Drag to move"><i data-lucide="grip-vertical"></i>${esc(def?.label || b.type)}</span>
      <button data-act="up" title="Move up"><i data-lucide="arrow-up"></i></button>
      <button data-act="down" title="Move down"><i data-lucide="arrow-down"></i></button>
      <button data-act="dup" title="Duplicate (Ctrl+D)"><i data-lucide="copy"></i></button>
      <button data-act="del" title="Delete"><i data-lucide="trash-2"></i></button>
    </div>
    <div class="ed-content">${fixPaths(renderBlock(b))}</div>
  </div>`;
}

function renderCanvas() {
  const canvas = $('#canvas');
  canvas.dataset.device = state.device;
  canvas.removeAttribute('style');
  applyTheme(canvas, state.site);
  $('#blockList').innerHTML = (page()?.blocks || []).map(blockHTML).join('');
  icons();
}
function rerenderBlock(id) {
  const b = findBlock(id);
  const el = $(`.ed-block[data-id="${id}"] .ed-content`);
  if (b && el) el.innerHTML = fixPaths(renderBlock(b));
}

function renderPageSelect() {
  $('#pageSelect').innerHTML = orderedSlugs().map((s) => `<option value="${esc(s)}" ${s === state.current ? 'selected' : ''}>${esc(state.pages[s].title || s)}${state.dirtyPages.has(s) ? ' •' : ''}</option>`).join('');
}
function orderedSlugs() {
  const order = (state.site.pages || []).map((p) => p.slug).filter((s) => state.pages[s]);
  return [...order, ...Object.keys(state.pages).filter((s) => !order.includes(s))];
}
function renderPageList() {
  $('#pageList').innerHTML = orderedSlugs().map((s) => {
    const p = state.pages[s];
    const meta = state.site.pages.find((x) => x.slug === s) || {};
    return `<li class="page-item ${s === state.current ? 'active' : ''}" data-slug="${esc(s)}">
      <i data-lucide="grip-vertical" class="grip"></i>
      <span class="name">${esc(p.title || s)}<br><span class="slug">/${esc(s)}</span></span>
      ${state.site.home === s ? '<span class="badge">Home</span>' : ''}
      ${meta.inNav === false ? '<span class="badge" style="background:#eee;color:#777">Hidden</span>' : ''}
    </li>`;
  }).join('');
  icons();
}

function renderStatus() {
  const n = state.dirtyPages.size + (state.siteDirty ? 1 : 0) + state.deleted.size;
  const badge = $('#dirtyCount');
  badge.hidden = !n; badge.textContent = n;
  const st = $('#saveState');
  st.textContent = n ? `${n} unpublished change${n > 1 ? 's' : ''} · saved locally` : 'All changes published';
  st.classList.toggle('dirty', !!n);
  $('#undoBtn').disabled = !undoStack.length;
  $('#redoBtn').disabled = !redoStack.length;
}

function renderAll() {
  renderPageSelect(); renderPageList(); renderCanvas(); renderInspector(); renderStatus();
  if (!$('[data-panel=ai]').hidden) renderAIBuilder();
}

/* ---------- Palette ---------- */
function renderPalette(filter = '') {
  const cats = {};
  for (const [type, def] of Object.entries(BLOCKS)) {
    if (filter && !`${def.label} ${type} ${def.category}`.toLowerCase().includes(filter.toLowerCase())) continue;
    (cats[def.category] ||= []).push([type, def]);
  }
  $('#palette').innerHTML = Object.entries(cats).map(([cat, items]) => `
    <div class="cat-title">${esc(cat)}</div>
    <div class="palette-grid">${items.map(([t, d]) => `<div class="tile" data-type="${t}" tabindex="0" role="button" aria-label="Add ${esc(d.label)}"><i data-lucide="${d.icon}"></i>${esc(d.label)}</div>`).join('')}</div>`).join('')
    || '<p class="hint">No blocks match.</p>';
  $$('#palette .palette-grid').forEach((grid) => Sortable.create(grid, {
    group: { name: 'blocks', pull: 'clone', put: false }, sort: false, animation: 150,
  }));
  icons();
}

/* ---------- Inspector ---------- */
function fieldHTML(f, value, scope) {
  const id = `f-${scope}-${f.key}`;
  const aiBtn = f.ai ? `<button type="button" class="mini-ai" data-ai-field="${f.key}" title="Write with AI"><i data-lucide="wand-sparkles"></i>AI</button>` : '';
  const label = `<span><label for="${id}">${esc(f.label)}</label>${aiBtn}</span>`;
  const attrs = `id="${id}" data-key="${f.key}" data-scope="${scope}"`;
  switch (f.type) {
    case 'textarea': return `<div class="field">${label}<textarea ${attrs} rows="${f.rows || 4}">${esc(value)}</textarea><div class="ai-inline" data-for="${f.key}" hidden></div></div>`;
    case 'code': return `<div class="field">${label}<textarea class="code" ${attrs} rows="${f.rows || 8}" spellcheck="false">${esc(value)}</textarea></div>`;
    case 'select': return `<div class="field">${label}<select ${attrs}>${f.options.map((o) => `<option ${o === String(value) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
    case 'number': return `<div class="field">${label}<input type="number" ${attrs} value="${esc(value)}"></div>`;
    case 'color': return `<div class="field">${label}<input type="color" ${attrs} value="${esc(value)}"></div>`;
    case 'image': {
      const preview = value ? (value.startsWith('content/') ? mediaCache[value] || '../' + value : value) : '';
      return `<div class="field img-field">${label}
        ${preview ? `<img class="thumb" src="${esc(preview)}" alt="">` : ''}
        <input type="text" ${attrs} value="${esc(value)}" placeholder="https://… or upload">
        <div class="img-actions">
          <label class="btn sm"><i data-lucide="upload"></i>Upload<input type="file" accept="image/*" data-upload="${f.key}" hidden></label>
          ${value ? `<button type="button" class="btn sm ghost danger" data-clear="${f.key}">Remove</button>` : ''}
        </div></div>`;
    }
    default: return `<div class="field">${label}<input type="text" ${attrs} value="${esc(value)}"><div class="ai-inline" data-for="${f.key}" hidden></div></div>`;
  }
}

function renderInspector() {
  const el = $('#inspector');
  const b = findBlock(state.selected);
  if (b) {
    const def = BLOCKS[b.type];
    el.innerHTML = `
      <div class="insp-head"><i data-lucide="${def.icon}"></i><h2>${esc(def.label)}</h2>
        <button class="icon-btn" data-close title="Close (Esc)"><i data-lucide="x"></i></button></div>
      <div class="insp-body">
        ${def.fields.length ? `<div class="group"><h3>Content</h3>${def.fields.map((f) => fieldHTML(f, b.props[f.key] ?? '', 'block')).join('')}</div>` : ''}
        <div class="group"><h3>Style</h3><div class="field-row">${COMMON_FIELDS.slice(0, 2).map((f) => fieldHTML(f, b.props[f.key] ?? '', 'block')).join('')}</div>
          ${COMMON_FIELDS.slice(2).map((f) => fieldHTML(f, b.props[f.key] ?? '', 'block')).join('')}</div>
        ${def.fields.some((f) => f.ai) ? `<div class="group"><div class="ai-box">
          <h3><i data-lucide="wand-sparkles"></i>Improve this block with AI</h3>
          <div class="chips" id="rewriteChips">${['Make it shorter', 'More persuasive', 'Fix grammar', 'More playful', 'More professional'].map((c) => `<span class="chip" data-quick="${c}">${c}</span>`).join('')}</div>
          <textarea id="rewriteInstr" class="prompt-preview" style="min-height:64px;font-family:inherit;font-size:13px" placeholder="e.g. Rewrite for a luxury hotel audience"></textarea>
          <button class="btn accent block" id="rewriteBtn"><i data-lucide="wand-sparkles"></i>Rewrite block</button>
        </div></div>` : ''}
        <div class="group"><div class="btn-row">
          <button class="btn sm" data-act="dup"><i data-lucide="copy"></i>Duplicate</button>
          <button class="btn sm danger" data-act="del"><i data-lucide="trash-2"></i>Delete</button>
        </div></div>
      </div>`;
  } else {
    const p = page();
    const t = state.site.theme || {};
    const meta = state.site.pages.find((x) => x.slug === state.current) || {};
    el.innerHTML = `
      <div class="insp-head"><i data-lucide="file-text"></i><h2>Page & site settings</h2></div>
      <div class="insp-body">
        <p class="hint" style="margin:0">Select a block on the canvas to edit it.</p>
        <div class="group"><h3>This page</h3>
          ${fieldHTML({ key: 'title', label: 'Page title', type: 'text' }, p.title, 'page')}
          ${fieldHTML({ key: 'slug', label: 'URL slug', type: 'text' }, p.slug, 'page')}
          ${fieldHTML({ key: 'description', label: 'SEO description', type: 'textarea', rows: 3 }, p.description || '', 'page')}
          <label class="check"><input type="checkbox" id="inNav" ${meta.inNav !== false ? 'checked' : ''}> Show in navigation</label>
          <label class="check"><input type="checkbox" id="isHome" ${state.site.home === state.current ? 'checked disabled' : ''}> Use as home page</label>
        </div>
        <div class="group"><h3>Site</h3>
          ${fieldHTML({ key: 'name', label: 'Site name', type: 'text' }, state.site.name || '', 'site')}
          ${fieldHTML({ key: 'tagline', label: 'Tagline', type: 'text' }, state.site.tagline || '', 'site')}
          ${fieldHTML({ key: 'footer', label: 'Footer text', type: 'text' }, state.site.footer || '', 'site')}
        </div>
        <div class="group"><h3>Theme</h3>
          <div class="field-row">
            ${fieldHTML({ key: 'accent', label: 'Accent', type: 'color' }, t.accent || '#1f6f5c', 'theme')}
            ${fieldHTML({ key: 'bg', label: 'Background', type: 'color' }, t.bg || '#fbfaf7', 'theme')}
          </div>
          <div class="field-row">
            ${fieldHTML({ key: 'text', label: 'Text', type: 'color' }, t.text || '#1b1d1f', 'theme')}
            ${fieldHTML({ key: 'radius', label: 'Corner radius', type: 'number' }, t.radius ?? 14, 'theme')}
          </div>
          ${fieldHTML({ key: 'fontPair', label: 'Fonts', type: 'select', options: Object.keys(FONT_PAIRS) }, fontPairName(t), 'theme')}
        </div>
      </div>`;
  }
  icons();
}

const FONT_PAIRS = {
  'Zodiak + General Sans': { headingFont: "'Zodiak', Georgia, serif", font: "'General Sans', system-ui, sans-serif" },
  'Cabinet Grotesk + Satoshi': { headingFont: "'Cabinet Grotesk', system-ui, sans-serif", font: "'Satoshi', system-ui, sans-serif" },
  'Sentient + Satoshi': { headingFont: "'Sentient', Georgia, serif", font: "'Satoshi', system-ui, sans-serif" },
  'All Satoshi': { headingFont: "'Satoshi', system-ui, sans-serif", font: "'Satoshi', system-ui, sans-serif" },
  'System (fastest)': { headingFont: 'system-ui, -apple-system, sans-serif', font: 'system-ui, -apple-system, sans-serif' },
};
const fontPairName = (t) => Object.entries(FONT_PAIRS).find(([, v]) => v.headingFont === t.headingFont)?.[0] || 'Zodiak + General Sans';

/* ============================================================
   Block operations
   ============================================================ */
function insertBlocks(blocks, index) {
  mutatePage((p) => {
    const at = index == null ? p.blocks.length : index;
    p.blocks.splice(at, 0, ...blocks);
  });
  state.selected = blocks[0]?.id || null;
  renderCanvas(); renderInspector();
  requestAnimationFrame(() => $(`.ed-block[data-id="${state.selected}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
}
function blockAction(act, id) {
  const blocks = page().blocks;
  const i = blocks.findIndex((b) => b.id === id);
  if (i < 0) return;
  if (act === 'del') {
    mutatePage((p) => p.blocks.splice(i, 1));
    if (state.selected === id) { state.selected = null; renderInspector(); }
    toast('Block deleted · Ctrl+Z to undo');
  } else if (act === 'dup') {
    const copy = { ...clone(blocks[i]), id: newBlock(blocks[i].type).id };
    insertBlocks([copy], i + 1);
  } else if (act === 'up' && i > 0) {
    mutatePage((p) => p.blocks.splice(i - 1, 0, p.blocks.splice(i, 1)[0]));
  } else if (act === 'down' && i < blocks.length - 1) {
    mutatePage((p) => p.blocks.splice(i + 1, 0, p.blocks.splice(i, 1)[0]));
  }
}
function select(id) {
  state.selected = id;
  $$('.ed-block').forEach((el) => el.classList.toggle('selected', el.dataset.id === id));
  renderInspector();
}

/* ============================================================
   Pages
   ============================================================ */
function switchPage(slug) {
  state.current = slug; state.selected = null;
  saveDraft(); renderAll();
}
async function addPage() {
  const title = await promptModal('New page', 'Page title', 'Services');
  if (!title) return;
  let slug = slugify(title), n = 2;
  while (state.pages[slug]) slug = `${slugify(title)}-${n++}`;
  pushHistory();
  state.pages[slug] = { slug, title, description: '', blocks: [newBlock('heading', { text: title, level: 'h1', pad: 'lg' })] };
  state.site.pages.push({ slug, title, inNav: true });
  state.deleted.delete(slug);
  state.dirtyPages.add(slug); state.siteDirty = true;
  switchPage(slug);
  toast(`Page “${title}” created`);
}
async function deletePage(slug) {
  if (Object.keys(state.pages).length <= 1) return toast('You need at least one page', true);
  const ok = await confirmModal('Delete page?', `“${esc(state.pages[slug].title)}” will be removed from your site the next time you publish.`, 'Delete page');
  if (!ok) return;
  pushHistory();
  delete state.pages[slug];
  state.site.pages = state.site.pages.filter((p) => p.slug !== slug);
  if (state.site.home === slug) state.site.home = orderedSlugs()[0];
  state.dirtyPages.delete(slug); state.deleted.add(slug); state.siteDirty = true;
  switchPage(state.site.home || orderedSlugs()[0]);
}
function renameSlug(newSlug) {
  const old = state.current;
  newSlug = slugify(newSlug);
  if (newSlug === old) return;
  if (state.pages[newSlug]) { toast(`A page with slug “${newSlug}” already exists`, true); renderInspector(); return; }
  pushHistory();
  const p = state.pages[old];
  p.slug = newSlug;
  state.pages[newSlug] = p; delete state.pages[old];
  state.site.pages.forEach((m) => { if (m.slug === old) m.slug = newSlug; });
  if (state.site.home === old) state.site.home = newSlug;
  state.deleted.add(old); state.deleted.delete(newSlug);
  state.dirtyPages.delete(old); state.dirtyPages.add(newSlug); state.siteDirty = true;
  state.current = newSlug;
  saveDraft(); renderAll();
}

/* ============================================================
   Modals & toasts
   ============================================================ */
function toast(msg, err = false, ms = 3200) {
  const t = document.createElement('div');
  t.className = `toast ${err ? 'err' : ''}`;
  t.innerHTML = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), err ? ms + 2500 : ms);
}
function openModal(html, onMount) {
  const m = $('#modal');
  $('#modalBody').innerHTML = html;
  icons();
  if (!m.open) m.showModal();
  $$('[data-modal-close]', m).forEach((b) => b.addEventListener('click', () => m.close()));
  onMount?.(m);
}
const closeModal = () => $('#modal').close();
function confirmModal(title, body, okLabel = 'Confirm') {
  return new Promise((resolve) => {
    openModal(`<div class="m-head"><h2>${esc(title)}</h2></div><div class="m-body"><p style="margin:0">${body}</p></div>
      <div class="m-foot"><button class="btn" data-no>Cancel</button><button class="btn primary" data-yes>${esc(okLabel)}</button></div>`, (m) => {
      const done = (v) => { m.close(); resolve(v); };
      $('[data-yes]', m).onclick = () => done(true);
      $('[data-no]', m).onclick = () => done(false);
      m.addEventListener('cancel', () => resolve(false), { once: true });
    });
  });
}
function promptModal(title, label, placeholder = '') {
  return new Promise((resolve) => {
    openModal(`<form method="dialog"><div class="m-head"><h2>${esc(title)}</h2></div><div class="m-body">
      <label class="field"><span>${esc(label)}</span><input type="text" id="pmInput" placeholder="${esc(placeholder)}" required></label></div>
      <div class="m-foot"><button type="button" class="btn" data-no>Cancel</button><button class="btn primary" type="submit">Create</button></div></form>`, (m) => {
      const input = $('#pmInput', m); input.focus();
      $('form', m).onsubmit = (e) => { e.preventDefault(); m.close(); resolve(input.value.trim()); };
      $('[data-no]', m).onclick = () => { m.close(); resolve(null); };
      m.addEventListener('cancel', () => resolve(null), { once: true });
    });
  });
}

/* ---------- Settings ---------- */
function openSettings(tab = 'github') {
  const g = GH.getConfig();
  const a = AI.getConfig();
  const prov = AI.PROVIDERS[a.provider] || AI.PROVIDERS.openai;
  openModal(`
    <div class="m-head"><h2>Settings</h2>
      <div class="m-tabs seg"><button data-stab="github" class="${tab === 'github' ? 'active' : ''}" style="width:auto;padding:0 12px">GitHub</button><button data-stab="ai" class="${tab === 'ai' ? 'active' : ''}" style="width:auto;padding:0 12px">AI</button></div>
    </div>
    <div class="m-body" data-spanel="github" ${tab !== 'github' ? 'hidden' : ''}>
      <div class="note">Pagecraft saves your content as JSON files in your repository using a
        <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">fine-grained personal access token</a>.
        Give it access to <b>only this repository</b> with <code>Contents: Read and write</code>. The token is stored only in this browser.</div>
      <div class="field-row">
        <label class="field"><span>Owner (user or org)</span><input type="text" id="ghOwner" value="${esc(g.owner)}" placeholder="your-username"></label>
        <label class="field"><span>Repository</span><input type="text" id="ghRepo" value="${esc(g.repo)}" placeholder="my-website"></label>
      </div>
      <div class="field-row">
        <label class="field"><span>Branch</span><input type="text" id="ghBranch" value="${esc(g.branch)}"></label>
        <label class="field"><span>Site folder in repo</span><input type="text" id="ghRoot" value="${esc(g.root)}" placeholder="(repo root) or docs"></label>
      </div>
      <label class="field"><span>Access token</span><input type="password" id="ghToken" value="${esc(g.token)}" placeholder="github_pat_…" autocomplete="off"></label>
      <div class="row-between"><span id="ghStatus" class="hint" style="margin:0"><span class="status-dot ${GH.isConfigured(g) ? '' : 'bad'}"></span>${GH.isConfigured(g) ? 'Configured' : 'Not connected'}</span>
        <div class="btn-row" style="flex:0"><button class="btn sm" id="ghTest">Test connection</button><button class="btn sm" id="ghPull"><i data-lucide="download"></i>Pull from GitHub</button></div></div>
    </div>
    <div class="m-body" data-spanel="ai" ${tab !== 'ai' ? 'hidden' : ''}>
      <div class="note">The AI builder calls your provider straight from the browser with your own key. Keys are stored only in this browser. No key? You can still copy the generated prompt into ChatGPT or Claude and paste the answer back.</div>
      <label class="field"><span>Provider</span><select id="aiProvider">${Object.entries(AI.PROVIDERS).map(([k, v]) => `<option value="${k}" ${k === a.provider ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <label class="field"><span>API key <a id="aiKeyHelp" href="${prov.keyHelp}" target="_blank" rel="noopener" style="font-size:12px;color:var(--ui-accent)" ${prov.keyHelp ? '' : 'hidden'}>Get a key</a></span><input type="password" id="aiKey" value="${esc(a.apiKey)}" autocomplete="off"></label>
      <div class="field-row">
        <label class="field"><span>Model</span><input type="text" id="aiModel" value="${esc(a.model)}" placeholder="${esc(prov.model)}"></label>
        <label class="field"><span>Creativity (0–1)</span><input type="number" id="aiTemp" step="0.1" min="0" max="1" value="${esc(a.temperature)}"></label>
      </div>
      <label class="field"><span>API base URL</span><input type="text" id="aiBase" value="${esc(a.baseUrl)}" placeholder="${esc(prov.baseUrl)}"></label>
      <div class="row-between"><span id="aiStatus" class="hint" style="margin:0"></span><button class="btn sm" id="aiTest">Test AI</button></div>
    </div>
    <div class="m-foot"><button class="btn" data-modal-close>Close</button><button class="btn primary" id="saveSettings">Save settings</button></div>`, (m) => {
    $$('[data-stab]', m).forEach((b) => (b.onclick = () => {
      $$('[data-stab]', m).forEach((x) => x.classList.toggle('active', x === b));
      $$('[data-spanel]', m).forEach((p) => (p.hidden = p.dataset.spanel !== b.dataset.stab));
    }));
    const readGH = () => ({ owner: $('#ghOwner').value.trim(), repo: $('#ghRepo').value.trim(), branch: $('#ghBranch').value.trim() || 'main', root: $('#ghRoot').value.trim(), token: $('#ghToken').value.trim() });
    const readAI = () => ({ provider: $('#aiProvider').value, apiKey: $('#aiKey').value.trim(), model: $('#aiModel').value.trim(), baseUrl: $('#aiBase').value.trim(), temperature: Number($('#aiTemp').value) || 0.7 });
    $('#aiProvider').onchange = () => {
      const p = AI.PROVIDERS[$('#aiProvider').value];
      $('#aiModel').placeholder = p.model; $('#aiBase').placeholder = p.baseUrl; $('#aiModel').value = ''; $('#aiBase').value = '';
      $('#aiKeyHelp').hidden = !p.keyHelp; $('#aiKeyHelp').href = p.keyHelp || '#';
    };
    $('#saveSettings').onclick = () => { GH.saveConfig(readGH()); AI.saveConfig(readAI()); m.close(); toast('Settings saved'); };
    $('#ghTest').onclick = async () => {
      const s = $('#ghStatus'); s.innerHTML = '<span class="status-dot"></span>Testing…';
      try {
        const { repo, canPush } = await GH.testConnection(readGH());
        s.innerHTML = `<span class="status-dot ${canPush ? 'ok' : 'bad'}"></span>${canPush ? 'Connected to' : 'Read-only access to'} ${esc(repo.full_name)}`;
      } catch (e) { s.innerHTML = `<span class="status-dot bad"></span>${esc(e.message)}`; }
    };
    $('#ghPull').onclick = async () => {
      const cfg = readGH();
      GH.saveConfig(cfg);
      const ok = await confirmModal('Pull content from GitHub?', 'This replaces your local draft (including unpublished changes) with the content in your repository.', 'Pull and replace');
      if (!ok) return;
      try {
        const { site, pages } = await GH.pullContent(cfg);
        pushHistory();
        state.site = { pages: [], theme: {}, ...site };
        state.pages = Object.keys(pages).length ? pages : { home: { slug: 'home', title: 'Home', blocks: [] } };
        if (!state.site.pages.length) state.site.pages = Object.keys(state.pages).map((s) => ({ slug: s, title: state.pages[s].title || s, inNav: true }));
        state.current = state.pages[state.site.home] ? state.site.home : Object.keys(state.pages)[0];
        state.selected = null; state.dirtyPages.clear(); state.siteDirty = false; state.deleted.clear();
        saveDraft(); renderAll();
        toast(`Pulled ${Object.keys(pages).length} page(s) from GitHub`);
      } catch (e) { toast(`Pull failed: ${esc(e.message)}`, true); }
    };
    $('#aiTest').onclick = async () => {
      const s = $('#aiStatus'); s.textContent = 'Testing…';
      try {
        const out = await AI.complete('Reply with JSON only.', 'Return {"ok": true}', readAI());
        s.innerHTML = `<span class="status-dot ok"></span>Working — model replied`;
        if (!out) throw new Error('Empty response');
      } catch (e) { s.innerHTML = `<span class="status-dot bad"></span>${esc(e.message)}`; }
    };
  });
}

/* ---------- Publish ---------- */
function openPublish() {
  const cfg = GH.getConfig();
  if (!GH.isConfigured(cfg)) { toast('Connect your GitHub repository first'); return openSettings('github'); }
  const files = [];
  if (state.siteDirty) files.push(['update', 'content/site.json']);
  state.dirtyPages.forEach((s) => state.pages[s] && files.push(['update', `content/pages/${s}.json`]));
  state.deleted.forEach((s) => !state.pages[s] && files.push(['delete', `content/pages/${s}.json`]));
  const site = GH.pagesUrl(cfg);
  openModal(`
    <div class="m-head"><h2>Publish to GitHub</h2><button class="icon-btn" data-modal-close><i data-lucide="x"></i></button></div>
    <div class="m-body">
      <div class="note">Commits to <b>${esc(cfg.owner)}/${esc(cfg.repo)}</b> on branch <code>${esc(cfg.branch)}</code>${cfg.root ? ` in <code>${esc(cfg.root)}/</code>` : ''}. GitHub Pages usually updates within a minute.</div>
      ${files.length ? `<ul class="change-list">${files.map(([k, f]) => `<li><span class="k ${k === 'delete' ? 'del' : 'add'}">${k}</span>${esc(f)}</li>`).join('')}</ul>` : '<p class="hint" style="margin:0">No unpublished changes. You can still force-publish every page.</p>'}
      <label class="check"><input type="checkbox" id="pubAll" ${files.length ? '' : 'checked'}> Publish all pages (not only changed ones)</label>
      <label class="field"><span>Commit message</span><input type="text" id="pubMsg" value="Update ${esc(page().title || state.current)} via Pagecraft"></label>
      <div id="pubResult"></div>
    </div>
    <div class="m-foot"><button class="btn" data-modal-close>Cancel</button><button class="btn primary" id="pubGo"><i data-lucide="github"></i>Commit & publish</button></div>`, (m) => {
    $('#pubGo').onclick = async () => {
      const btn = $('#pubGo');
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Publishing…';
      const all = $('#pubAll').checked;
      // keep nav titles in sync with page titles
      state.site.pages.forEach((m) => { if (state.pages[m.slug]) m.title = state.pages[m.slug].title; });
      const out = [{ path: 'content/site.json', content: JSON.stringify(state.site, null, 2) + '\n' }];
      const slugs = all ? Object.keys(state.pages) : [...state.dirtyPages].filter((s) => state.pages[s]);
      slugs.forEach((s) => out.push({ path: `content/pages/${s}.json`, content: JSON.stringify(state.pages[s], null, 2) + '\n' }));
      const dels = [...state.deleted].filter((s) => !state.pages[s]).map((s) => `content/pages/${s}.json`);
      try {
        const commit = await GH.commitFiles(cfg, out, dels, $('#pubMsg').value || 'Update content via Pagecraft');
        state.dirtyPages.clear(); state.siteDirty = false; state.deleted.clear();
        saveDraft(); renderPageSelect();
        $('#pubResult').innerHTML = `<div class="note"><span class="status-dot ok"></span>Published${commit ? ` · <a href="${esc(commit.html_url)}" target="_blank" rel="noopener">view commit ${esc(commit.sha.slice(0, 7))}</a>` : ''}${site ? ` · <a href="${esc(site)}" target="_blank" rel="noopener">open live site</a>` : ''}</div>`;
        btn.innerHTML = 'Done'; btn.onclick = () => m.close(); btn.disabled = false;
        toast('Published to GitHub');
      } catch (e) {
        btn.disabled = false; btn.innerHTML = '<i data-lucide="github"></i>Try again'; icons();
        $('#pubResult').innerHTML = `<div class="note" style="color:var(--ui-danger)">${esc(e.message)}${e.status === 401 || e.status === 403 ? '<br>Check that your token has <code>Contents: Read and write</code> on this repository.' : ''}${e.status === 409 || e.status === 422 ? '<br>The branch changed or is protected. Pull from GitHub, then try again.' : ''}</div>`;
      }
    };
  });
}

/* ---------- Import / export ---------- */
function openData() {
  openModal(`
    <div class="m-head"><h2>Import & export</h2><button class="icon-btn" data-modal-close><i data-lucide="x"></i></button></div>
    <div class="m-body">
      <div class="btn-row"><button class="btn" id="exportBtn"><i data-lucide="download"></i>Export all content (.json)</button>
      <label class="btn"><i data-lucide="upload"></i>Import content<input type="file" accept="application/json" id="importFile" hidden></label></div>
      <div class="note">Import accepts a file exported from Pagecraft, or a single page JSON with a <code>blocks</code> array (added as a new page).</div>
      <div class="btn-row"><button class="btn danger" id="resetBtn"><i data-lucide="rotate-ccw"></i>Discard local draft & reload from site files</button></div>
    </div>`, (m) => {
    $('#exportBtn').onclick = () => {
      const blob = new Blob([JSON.stringify({ site: state.site, pages: state.pages }, null, 2)], { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `pagecraft-${slugify(state.site.name)}-${new Date().toISOString().slice(0, 10)}.json` });
      a.click(); URL.revokeObjectURL(a.href);
    };
    $('#importFile').onchange = async (e) => {
      try {
        const data = JSON.parse(await e.target.files[0].text());
        pushHistory();
        if (data.site && data.pages) {
          state.site = data.site; state.pages = data.pages;
          Object.keys(state.pages).forEach((s) => state.dirtyPages.add(s)); state.siteDirty = true;
          state.current = Object.keys(state.pages)[0];
        } else if (Array.isArray(data.blocks)) {
          let slug = slugify(data.slug || data.title || 'imported'); while (state.pages[slug]) slug += '-1';
          state.pages[slug] = { slug, title: data.title || slug, description: data.description || '', blocks: data.blocks.map((b) => ({ ...newBlock(b.type), ...b, id: newBlock(b.type).id })) };
          state.site.pages.push({ slug, title: state.pages[slug].title, inNav: true });
          state.dirtyPages.add(slug); state.siteDirty = true; state.current = slug;
        } else throw new Error('Unrecognised file');
        state.selected = null; saveDraft(); renderAll(); m.close(); toast('Imported');
      } catch (err) { toast(`Import failed: ${esc(err.message)}`, true); }
    };
    $('#resetBtn').onclick = async () => {
      const ok = await confirmModal('Discard local draft?', 'Unpublished changes in this browser will be lost.', 'Discard');
      if (!ok) return;
      store.remove(DRAFT_KEY); await loadFromFiles(); state.selected = null; undoStack.length = 0; saveDraft(); renderAll(); toast('Reloaded from site files');
    };
  });
}

/* ============================================================
   AI prompt builder
   ============================================================ */
const ai = {
  mode: 'page', topic: '', audience: '', goal: '', tones: ['Professional'], length: 'medium',
  sections: ['hero', 'features', 'quote', 'cta'], keywords: '', language: 'English', extra: '',
  promptEdited: false, prompt: '', results: [], busy: false, instruction: '',
  ...JSON.parse(store.get('pc:aiForm') || '{}'),
};
ai.busy = false;
const saveAIForm = () => {
  const { results, busy, ...rest } = ai;
  store.set('pc:aiForm', JSON.stringify(rest));
};
const getTemplates = () => [...AI.DEFAULT_TEMPLATES, ...JSON.parse(store.get(TPL_KEY) || '[]')];
const LANGS = ['English', 'French', 'Spanish', 'Portuguese', 'German', 'Yoruba', 'Igbo', 'Hausa', 'Swahili', 'Arabic', 'Chinese', 'Hindi'];

function currentPrompt() {
  if (ai.mode === 'rewrite') {
    const b = findBlock(state.selected);
    return b ? AI.buildRewritePrompt(b, ai.instruction || 'Improve the copy.') : null;
  }
  return AI.buildPrompt(ai, state.site);
}
function promptText() {
  const p = currentPrompt();
  return p ? `${p.system}\n\n${p.user}` : '';
}

function renderAIBuilder() {
  const box = $('#aiBuilder');
  const sel = findBlock(state.selected);
  if (!ai.promptEdited) ai.prompt = promptText();
  const configured = AI.isConfigured();
  const tpls = getTemplates();
  box.innerHTML = `
    <div class="ai-steps">
      <div class="tpl-row">
        <select id="tplSelect" class="search" aria-label="Prompt templates"><option value="">Start from a template…</option>${tpls.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('')}</select>
        <button class="icon-btn" id="tplSave" title="Save current settings as template"><i data-lucide="bookmark-plus"></i></button>
      </div>
      <div class="seg" style="width:100%">
        ${[['page', 'Full page'], ['section', 'Sections'], ['rewrite', 'Rewrite']].map(([k, l]) => `<button data-aimode="${k}" class="${ai.mode === k ? 'active' : ''}" style="flex:1;width:auto;font-size:12.5px;font-weight:500">${l}</button>`).join('')}
      </div>
      ${ai.mode === 'rewrite' ? `
        <div class="note">${sel ? `Rewriting: <b>${esc(BLOCKS[sel.type].label)}</b> block` : 'Click a block on the canvas to choose what to rewrite.'}</div>
        <div class="chips">${['Make it shorter', 'More persuasive', 'Fix grammar', 'Add urgency', 'Simplify the language', 'Translate to French'].map((c) => `<span class="chip ${ai.instruction === c ? 'on' : ''}" data-instr="${c}">${c}</span>`).join('')}</div>
        <label class="field"><span>Instruction</span><textarea data-ai="instruction" rows="3" placeholder="What should change?">${esc(ai.instruction)}</textarea></label>
      ` : `
        <label class="field"><span>What is the website about?</span><textarea data-ai="topic" rows="3" placeholder="e.g. A fintech app that helps freelancers in Nigeria get paid in USD">${esc(ai.topic)}</textarea></label>
        <label class="field"><span>Who is it for?</span><input type="text" data-ai="audience" value="${esc(ai.audience)}" placeholder="e.g. Freelance designers and developers"></label>
        <label class="field"><span>Main goal / call to action</span><input type="text" data-ai="goal" value="${esc(ai.goal)}" placeholder="e.g. Download the app"></label>
        <div class="field"><span>Tone of voice</span><div class="chips">${AI.TONES.map((t) => `<span class="chip ${ai.tones.includes(t) ? 'on' : ''}" data-tone="${t}">${t}</span>`).join('')}</div></div>
        <div class="field"><span>Length</span><div class="chips">${Object.keys(AI.LENGTHS).map((l) => `<span class="chip ${ai.length === l ? 'on' : ''}" data-len="${l}">${l[0].toUpperCase() + l.slice(1)}</span>`).join('')}</div></div>
        <div class="field"><span>Blocks to generate <small style="font-weight:400;color:var(--ui-faint)">in click order</small></span><div class="chips">${Object.entries(BLOCKS).filter(([, d]) => d.fields.some((f) => f.ai)).map(([t, d]) => {
          const i = ai.sections.indexOf(t);
          return `<span class="chip ${i > -1 ? 'on' : ''}" data-sec="${t}">${i > -1 ? `<span class="ord">${i + 1}</span>` : ''}${esc(d.label)}</span>`;
        }).join('')}</div></div>
        <details class="adv"><summary>More options</summary>
          <div class="ai-steps">
            <label class="field"><span>Keywords</span><input type="text" data-ai="keywords" value="${esc(ai.keywords)}" placeholder="comma separated"></label>
            <label class="field"><span>Language</span><select data-ai="language">${LANGS.map((l) => `<option ${l === ai.language ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label class="field"><span>Extra instructions</span><textarea data-ai="extra" rows="2" placeholder="e.g. Mention free shipping over ₦50,000">${esc(ai.extra)}</textarea></label>
          </div>
        </details>
      `}
      <div class="field"><span>Prompt preview ${ai.promptEdited ? '<button class="mini-ai" id="promptReset">Reset</button>' : '<small style="font-weight:400;color:var(--ui-faint)">editable</small>'}</span>
        <textarea class="prompt-preview" id="promptPreview">${esc(ai.prompt)}</textarea></div>
      <div class="btn-row">
        <button class="btn" id="copyPrompt"><i data-lucide="clipboard-copy"></i>Copy</button>
        <button class="btn accent" id="genBtn" ${ai.busy || (ai.mode === 'rewrite' && !sel) ? 'disabled' : ''}>${ai.busy ? '<span class="spinner"></span>Generating…' : '<i data-lucide="wand-sparkles"></i>Generate'}</button>
      </div>
      ${configured ? '' : '<p class="hint" style="margin:0">No AI key yet. <a href="#" id="aiSetup" style="color:var(--ui-accent)">Add one in Settings</a>, or copy the prompt into any chatbot and paste the reply below.</p>'}
      ${ai.mode !== 'rewrite' ? `<details class="adv" ${configured ? '' : 'open'}><summary>Paste an AI reply</summary>
        <textarea class="prompt-preview" id="pasteReply" style="min-height:90px" placeholder='{"blocks":[ … ]}'></textarea>
        <button class="btn sm" id="parseReply" style="margin-top:6px">Use this reply</button></details>` : ''}
      ${ai.results.length ? `
        <div class="ai-result">
          <div class="row-between"><h3 class="panel-title">Generated · ${ai.results.length}</h3><button class="btn sm ghost" id="clearResults">Clear</button></div>
          <p class="hint" style="margin:0">Drag any block onto the page, or insert them all.</p>
          <div id="aiResultList">${ai.results.map((b, i) => `<div class="ai-result-item tile" data-ai-index="${i}"><i data-lucide="${BLOCKS[b.type].icon}"></i><span class="t">${esc(BLOCKS[b.type].label)}<small>${esc(b.props.title || b.props.text || b.props.body || b.props.items || '').slice(0, 60)}</small></span><button class="icon-btn" data-ins="${i}" title="Insert"><i data-lucide="plus"></i></button></div>`).join('')}</div>
          <div class="btn-row"><button class="btn primary" id="insAll"><i data-lucide="list-plus"></i>Insert all</button><button class="btn" id="replaceAll"><i data-lucide="replace"></i>Replace page</button></div>
        </div>` : ''}
    </div>`;
  icons();
  const list = $('#aiResultList');
  if (list) Sortable.create(list, { group: { name: 'blocks', pull: 'clone', put: false }, sort: false, animation: 150 });
}

function setResults(raw) {
  const blocks = AI.normalizeBlocks(raw);
  if (!blocks.length) throw new Error('The reply had no recognisable blocks');
  ai.results = blocks;
  renderAIBuilder();
  toast(`Generated ${blocks.length} block${blocks.length > 1 ? 's' : ''}`);
}

async function runAI() {
  if (!AI.isConfigured()) { toast('Add an AI key in Settings, or copy the prompt'); return openSettings('ai'); }
  const p = currentPrompt();
  if (!p) return;
  // honour manual edits to the preview
  const user = ai.promptEdited ? ai.prompt.replace(p.system, '').trim() : p.user;
  ai.busy = true; renderAIBuilder();
  try {
    const text = await AI.complete(p.system, user);
    const json = AI.extractJSON(text);
    if (ai.mode === 'rewrite') applyRewrite(json);
    else setResults(json);
  } catch (e) {
    toast(`AI error: ${esc(e.message)}`, true);
  } finally { ai.busy = false; renderAIBuilder(); }
}

function applyRewrite(json) {
  const b = findBlock(state.selected);
  if (!b) return;
  const [nb] = AI.normalizeBlocks(json.type ? json : { ...json, type: b.type });
  if (!nb) throw new Error('Could not read the rewritten block');
  mutatePage(() => { Object.assign(b.props, nb.props); });
  toast('Block rewritten · Ctrl+Z to undo');
}

async function rewriteSelected(instruction) {
  const b = findBlock(state.selected);
  if (!b) return;
  if (!AI.isConfigured()) { toast('Add an AI key in Settings first'); return openSettings('ai'); }
  const btn = $('#rewriteBtn');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Rewriting…'; }
  try {
    const p = AI.buildRewritePrompt(b, instruction || 'Improve the copy.');
    applyRewrite(AI.extractJSON(await AI.complete(p.system, p.user)));
  } catch (e) { toast(`AI error: ${esc(e.message)}`, true); renderInspector(); }
}

async function aiField(key, instruction) {
  const b = findBlock(state.selected);
  if (!b) return;
  if (!AI.isConfigured()) { toast('Add an AI key in Settings first'); return openSettings('ai'); }
  const p = AI.buildFieldPrompt(b, key, instruction || 'Write better, clearer copy for this field.');
  const row = $(`.ai-inline[data-for="${key}"]`);
  if (row) row.innerHTML = '<span class="hint" style="margin:0;display:flex;gap:6px;align-items:center"><span class="spinner"></span>Writing…</span>';
  try {
    const out = AI.extractJSON(await AI.complete(p.system, p.user));
    const v = Array.isArray(out.value) ? out.value.join('\n') : String(out.value ?? '');
    mutatePage(() => { b.props[key] = v; });
  } catch (e) { toast(`AI error: ${esc(e.message)}`, true); renderInspector(); }
}

/* ============================================================
   Events
   ============================================================ */
function bindEvents() {
  // Sidebar tabs
  $$('.tabs button').forEach((t) => (t.onclick = () => {
    $$('.tabs button').forEach((x) => x.classList.toggle('active', x === t));
    $$('.tab-panel').forEach((p) => (p.hidden = p.dataset.panel !== t.dataset.tab));
    if (t.dataset.tab === 'ai') renderAIBuilder();
  }));

  // Palette: click / Enter to append
  $('#palette').addEventListener('click', (e) => {
    const tile = e.target.closest('.tile'); if (!tile) return;
    insertBlocks([newBlock(tile.dataset.type)]);
  });
  $('#palette').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.classList.contains('tile')) insertBlocks([newBlock(e.target.dataset.type)]);
  });
  $('#blockSearch').addEventListener('input', (e) => renderPalette(e.target.value));

  // Canvas drag & drop
  Sortable.create($('#blockList'), {
    group: { name: 'blocks', pull: false, put: true },
    animation: 160,
    filter: '.ed-toolbar button',
    preventOnFilter: false,
    ghostClass: 'sortable-ghost',
    onAdd(evt) {
      const item = evt.item;
      const idx = evt.newIndex;
      let block;
      if (item.dataset.aiIndex != null) {
        const r = ai.results[Number(item.dataset.aiIndex)];
        block = newBlock(r.type, r.props);
      } else block = newBlock(item.dataset.type);
      item.remove();
      insertBlocks([block], idx);
    },
    onEnd(evt) {
      if (evt.from !== evt.to || evt.oldIndex === evt.newIndex) return;
      const { oldIndex, newIndex } = evt;
      mutatePage((p) => p.blocks.splice(newIndex, 0, p.blocks.splice(oldIndex, 1)[0]));
    },
  });

  $('#blockList').addEventListener('click', (e) => {
    const btn = e.target.closest('.ed-toolbar button');
    const el = e.target.closest('.ed-block');
    if (btn && el) { e.stopPropagation(); return blockAction(btn.dataset.act, el.dataset.id); }
    if (el) { e.preventDefault(); select(el.dataset.id); }
  });
  $('#stage').addEventListener('click', (e) => { if (!e.target.closest('.ed-block') && state.selected) select(null); });

  // Inspector inputs
  let typing = false;
  const insp = $('#inspector');
  insp.addEventListener('input', (e) => {
    const el = e.target; const key = el.dataset.key; const scope = el.dataset.scope;
    if (!key || el.type === 'file') return;
    if (scope === 'block') {
      const b = findBlock(state.selected); if (!b) return;
      if (!typing) { pushHistory(); typing = true; }
      b.props[key] = el.value;
      state.dirtyPages.add(state.current); saveDraft(); rerenderBlock(b.id);
    } else if (scope === 'page' && key !== 'slug') {
      if (!typing) { pushHistory(); typing = true; }
      page()[key] = el.value;
      if (key === 'title') { const m = state.site.pages.find((x) => x.slug === state.current); if (m) { m.title = el.value; state.siteDirty = true; } renderPageSelect(); renderPageList(); }
      state.dirtyPages.add(state.current); saveDraft();
    } else if (scope === 'site') {
      if (!typing) { pushHistory(); typing = true; }
      state.site[key] = el.value; state.siteDirty = true; saveDraft();
    } else if (scope === 'theme') {
      if (!typing) { pushHistory(); typing = true; }
      state.site.theme ||= {};
      if (key === 'fontPair') Object.assign(state.site.theme, FONT_PAIRS[el.value]);
      else state.site.theme[key] = key === 'radius' ? Number(el.value) : el.value;
      state.siteDirty = true; saveDraft(); applyTheme($('#canvas'), state.site);
    }
  });
  insp.addEventListener('change', (e) => {
    const el = e.target;
    typing = false;
    if (el.dataset.scope === 'block' && el.tagName === 'SELECT') renderCanvas();
    if (el.dataset.key === 'src' || el.dataset.key === 'image') renderInspector();
    if (el.dataset.scope === 'page' && el.dataset.key === 'slug') renameSlug(el.value);
    if (el.id === 'inNav') mutateSite((s) => { const m = s.pages.find((x) => x.slug === state.current); if (m) m.inNav = el.checked; });
    if (el.id === 'isHome' && el.checked) mutateSite((s) => { s.home = state.current; });
    if (el.dataset.upload) handleUpload(el.dataset.upload, el.files[0]);
  });
  insp.addEventListener('focusout', () => { typing = false; });
  insp.addEventListener('click', (e) => {
    const t = e.target.closest('button, .chip'); if (!t) return;
    if (t.matches('[data-close]')) return select(null);
    if (t.dataset.act) return blockAction(t.dataset.act, state.selected);
    if (t.dataset.clear) { const b = findBlock(state.selected); mutatePage(() => { b.props[t.dataset.clear] = ''; }); return; }
    if (t.dataset.quick) { $('#rewriteInstr').value = t.dataset.quick; $$('#rewriteChips .chip').forEach((c) => c.classList.toggle('on', c === t)); return; }
    if (t.id === 'rewriteBtn') return rewriteSelected($('#rewriteInstr').value.trim());
    if (t.dataset.aiField) {
      const key = t.dataset.aiField;
      const row = $(`.ai-inline[data-for="${key}"]`);
      if (!row) return aiField(key);
      row.hidden = !row.hidden;
      row.innerHTML = `<div class="tpl-row"><input type="text" class="search" placeholder="e.g. punchier, mention free delivery" data-ai-instr="${key}"><button class="btn sm accent" data-ai-go="${key}">Write</button></div>`;
      row.querySelector('input').focus();
      return;
    }
    if (t.dataset.aiGo) return aiField(t.dataset.aiGo, $(`[data-ai-instr="${t.dataset.aiGo}"]`).value.trim());
  });
  insp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.dataset.aiInstr) { e.preventDefault(); aiField(e.target.dataset.aiInstr, e.target.value.trim()); }
  });

  // AI builder events (delegated)
  const ab = $('#aiBuilder');
  ab.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'promptPreview') { ai.prompt = el.value; if (!ai.promptEdited) { ai.promptEdited = true; } saveAIForm(); return; }
    if (el.dataset.ai) { ai[el.dataset.ai] = el.value; saveAIForm(); if (!ai.promptEdited) { ai.prompt = promptText(); $('#promptPreview').value = ai.prompt; } }
  });
  ab.addEventListener('click', async (e) => {
    const t = e.target.closest('button, .chip, a'); if (!t) return;
    if (t.dataset.aimode) { ai.mode = t.dataset.aimode; ai.promptEdited = false; saveAIForm(); return renderAIBuilder(); }
    if (t.dataset.tone) { ai.tones = ai.tones.includes(t.dataset.tone) ? ai.tones.filter((x) => x !== t.dataset.tone) : [...ai.tones, t.dataset.tone]; }
    else if (t.dataset.len) ai.length = t.dataset.len;
    else if (t.dataset.sec) ai.sections = ai.sections.includes(t.dataset.sec) ? ai.sections.filter((x) => x !== t.dataset.sec) : [...ai.sections, t.dataset.sec];
    else if (t.dataset.instr) ai.instruction = t.dataset.instr;
    else if (t.id === 'promptReset') ai.promptEdited = false;
    else if (t.id === 'copyPrompt') { await navigator.clipboard.writeText(ai.prompt).then(() => toast('Prompt copied'), () => toast('Copy failed — select the text manually', true)); return; }
    else if (t.id === 'genBtn') return runAI();
    else if (t.id === 'aiSetup') { e.preventDefault(); return openSettings('ai'); }
    else if (t.id === 'parseReply') { try { setResults(AI.extractJSON($('#pasteReply').value)); } catch (err) { toast(esc(err.message), true); } return; }
    else if (t.id === 'clearResults') ai.results = [];
    else if (t.dataset.ins != null) { const r = ai.results[Number(t.dataset.ins)]; return insertBlocks([newBlock(r.type, r.props)]); }
    else if (t.id === 'insAll') return insertBlocks(ai.results.map((r) => newBlock(r.type, r.props)));
    else if (t.id === 'replaceAll') {
      const ok = await confirmModal('Replace this page?', 'All blocks on this page will be replaced with the generated ones. You can undo this.', 'Replace');
      if (!ok) return;
      mutatePage((p) => { p.blocks = ai.results.map((r) => newBlock(r.type, r.props)); });
      return toast('Page replaced');
    } else if (t.id === 'tplSave') {
      const name = await promptModal('Save prompt template', 'Template name', 'My landing page');
      if (!name) return;
      const { results, busy, prompt, promptEdited, ...form } = ai;
      store.set(TPL_KEY, JSON.stringify([...JSON.parse(store.get(TPL_KEY) || '[]'), { ...form, name }]));
      toast('Template saved');
    } else return;
    saveAIForm(); renderAIBuilder();
  });
  ab.addEventListener('change', (e) => {
    if (e.target.id === 'tplSelect' && e.target.value !== '') {
      const t = getTemplates()[Number(e.target.value)];
      Object.assign(ai, clone(t), { promptEdited: false });
      saveAIForm(); renderAIBuilder();
    }
  });

  // Pages
  $('#pageSelect').onchange = (e) => switchPage(e.target.value);
  $('#addPageBtn').onclick = addPage;
  $('#pageList').addEventListener('click', (e) => { const li = e.target.closest('.page-item'); if (li) switchPage(li.dataset.slug); });
  $('#pageList').addEventListener('contextmenu', (e) => { const li = e.target.closest('.page-item'); if (li) { e.preventDefault(); deletePage(li.dataset.slug); } });
  Sortable.create($('#pageList'), {
    handle: '.grip', animation: 150,
    onEnd() {
      const order = $$('#pageList .page-item').map((li) => li.dataset.slug);
      mutateSite((s) => { s.pages.sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug)); });
    },
  });

  // Top bar
  $$('[data-device]').forEach((b) => (b.onclick = () => {
    state.device = b.dataset.device;
    $$('[data-device]').forEach((x) => x.classList.toggle('active', x === b));
    $('#canvas').dataset.device = state.device;
  }));
  $('#undoBtn').onclick = undo;
  $('#redoBtn').onclick = redo;
  $('#settingsBtn').onclick = () => openSettings();
  $('#publishBtn').onclick = openPublish;
  $('#dataBtn').onclick = openData;
  $('#previewBtn').onclick = () => window.open(`../index.html?draft=1#/${state.current}`, '_blank');

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    const inField = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z' && !inField) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 'y' && !inField) { e.preventDefault(); redo(); }
    else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); openPublish(); }
    else if (mod && e.key.toLowerCase() === 'd' && state.selected && !inField) { e.preventDefault(); blockAction('dup', state.selected); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selected && !inField) { e.preventDefault(); blockAction('del', state.selected); }
    else if (e.key === 'Escape' && state.selected && !$('#modal').open) select(null);
  });
}

async function handleUpload(key, file) {
  if (!file) return;
  const b = findBlock(state.selected);
  const cfg = GH.getConfig();
  try {
    let value;
    if (GH.isConfigured(cfg)) {
      toast('Uploading image to GitHub…');
      value = await GH.uploadMedia(cfg, file);
      mediaCache[value] = URL.createObjectURL(file);
    } else {
      if (file.size > 400_000) throw new Error('Connect GitHub to upload images larger than 400 KB (otherwise they are embedded in the page file).');
      value = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
    }
    mutatePage(() => { b.props[key] = value; });
    toast('Image added');
  } catch (e) { toast(esc(e.message), true); }
}

/* ============================================================
   Boot
   ============================================================ */
(async () => {
  await loadInitial();
  state.site.pages ||= [];
  state.site.theme ||= {};
  renderPalette();
  bindEvents();
  renderAll();
  if (!GH.isConfigured() && !store.get('pc:welcomed')) {
    store.set('pc:welcomed', '1');
    toast('Welcome to Pagecraft. Drag blocks to build, then connect GitHub in Settings to publish.', false, 6000);
  }
})();
