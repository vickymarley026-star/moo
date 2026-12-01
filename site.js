import { store } from './store.js';
import { renderPage, applyTheme, esc } from './blocks.js';

const bust = () => `?v=${Date.now()}`;
const getJSON = (path) => fetch(path + bust()).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });

let site = null;
// ?draft=1 previews unpublished changes saved by the editor in this browser
const draft = new URLSearchParams(location.search).has('draft') ? JSON.parse(store.get('pc:draft') || 'null') : null;

function currentSlug() {
  const h = location.hash.replace(/^#\/?/, '');
  const q = new URLSearchParams(location.search).get('page');
  return (h && !h.includes('=') && site?.pages?.some((p) => p.slug === h) ? h : q) || site?.home || 'home';
}

function renderChrome(slug) {
  document.getElementById('nav').innerHTML = `
    <a class="pc-brand" href="#/">${esc(site.name || 'My Site')}</a>
    <nav aria-label="Main"><ul>${(site.pages || []).filter((p) => p.inNav !== false)
      .map((p) => `<li><a href="#/${esc(p.slug)}" ${p.slug === slug ? 'aria-current="page"' : ''}>${esc(p.title)}</a></li>`).join('')}</ul></nav>`;
  document.getElementById('footer').innerHTML = `<span>${esc(site.footer || `© ${new Date().getFullYear()} ${site.name || ''}`)}</span><span>${esc(site.tagline || '')}</span>`;
}

async function route() {
  const slug = currentSlug();
  const app = document.getElementById('app');
  renderChrome(slug);
  try {
    const page = draft?.pages?.[slug] || await getJSON(`content/pages/${slug}.json`);
    document.title = `${page.title || slug} · ${site.name || ''}`;
    document.querySelector('meta[name=description]').content = page.description || site.tagline || '';
    app.innerHTML = renderPage(page);
  } catch {
    app.innerHTML = `<section class="pc-block pad-xl"><div class="pc-inner w-narrow"><h1>Page not found</h1><p>There is no page called “${esc(slug)}”. <a href="#/">Go home</a>.</p></div></section>`;
  }
  // Same-page anchors like #features
  window.scrollTo(0, 0);
}

// Let in-page anchors (#contact) scroll instead of routing
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  const id = a.getAttribute('href').slice(1);
  if (id.startsWith('/')) return;
  const el = document.getElementById(id);
  if (el) { e.preventDefault(); el.scrollIntoView({ behavior: 'smooth' }); }
});

(async () => {
  try { site = draft?.site || await getJSON('content/site.json'); } catch { site = { name: 'My Site', pages: [{ slug: 'home', title: 'Home' }] }; }
  applyTheme(document.body, site);
  if (draft) {
    const bar = document.createElement('div');
    bar.textContent = 'Draft preview: showing unpublished changes from the editor';
    bar.style.cssText = 'position:fixed;bottom:12px;left:50%;transform:translateX(-50%);background:#1c1d1f;color:#fff;padding:8px 14px;border-radius:99px;font:500 13px system-ui;z-index:99';
    document.body.append(bar);
  }
  window.addEventListener('hashchange', () => { if (location.hash.startsWith('#/') || location.hash === '') route(); });
  route();
})();
