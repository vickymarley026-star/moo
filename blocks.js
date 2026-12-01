// Pagecraft block registry — shared by the public site and the admin editor.
// Each block: { label, icon, category, defaults, fields, render(props) }

export const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Tiny, safe markdown: **bold**, *italic*, [text](url), line breaks, paragraphs
export function md(src = '') {
  const inline = (t) =>
    esc(t)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/|#|mailto:)[^)\s]*)\)/g, '<a href="$2">$1</a>');
  return String(src)
    .split(/\n{2,}/)
    .map((p) => {
      const lines = p.split('\n');
      if (lines.every((l) => /^\s*[-*]\s+/.test(l)))
        return '<ul>' + lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ''))}</li>`).join('') + '</ul>';
      return `<p>${lines.map(inline).join('<br>')}</p>`;
    })
    .join('');
}

const safeUrl = (u = '') => (/^(https?:|\/|#|mailto:|tel:|\.{0,2}\/|[\w-]+\.html|\?)/i.test(u) || u === '' ? u : '#');
const lines = (s = '') => String(s).split('\n').map((l) => l.trim()).filter(Boolean);
const pairs = (s = '') => lines(s).map((l) => l.split('|').map((x) => x.trim()));

// Common style fields applied to every block wrapper
export const COMMON_FIELDS = [
  { key: 'bg', label: 'Background', type: 'select', options: ['none', 'subtle', 'accent', 'dark'] },
  { key: 'pad', label: 'Spacing', type: 'select', options: ['sm', 'md', 'lg', 'xl'] },
  { key: 'width', label: 'Content width', type: 'select', options: ['narrow', 'normal', 'wide', 'full'] },
  { key: 'anchor', label: 'Anchor ID (for #links)', type: 'text' },
];
export const COMMON_DEFAULTS = { bg: 'none', pad: 'md', width: 'normal', anchor: '' };

export const BLOCKS = {
  hero: {
    label: 'Hero', icon: 'sparkles', category: 'Layout',
    defaults: {
      eyebrow: 'Welcome', title: 'Build something people remember',
      subtitle: 'A short sentence that explains what you do and who it is for.',
      buttonText: 'Get started', buttonUrl: '#contact', secondaryText: 'Learn more', secondaryUrl: '#features',
      image: '', align: 'left', pad: 'xl',
    },
    fields: [
      { key: 'eyebrow', label: 'Eyebrow', type: 'text' },
      { key: 'title', label: 'Title', type: 'text', ai: true },
      { key: 'subtitle', label: 'Subtitle', type: 'textarea', ai: true },
      { key: 'buttonText', label: 'Primary button', type: 'text' },
      { key: 'buttonUrl', label: 'Primary link', type: 'text' },
      { key: 'secondaryText', label: 'Secondary button', type: 'text' },
      { key: 'secondaryUrl', label: 'Secondary link', type: 'text' },
      { key: 'image', label: 'Image', type: 'image' },
      { key: 'align', label: 'Alignment', type: 'select', options: ['left', 'center'] },
    ],
    render: (p) => `
      <div class="pc-hero ${p.image ? 'has-img' : ''} align-${esc(p.align)}">
        <div class="pc-hero-copy">
          ${p.eyebrow ? `<span class="pc-eyebrow">${esc(p.eyebrow)}</span>` : ''}
          <h1>${esc(p.title)}</h1>
          ${p.subtitle ? `<p class="pc-lead">${esc(p.subtitle)}</p>` : ''}
          <div class="pc-actions">
            ${p.buttonText ? `<a class="pc-btn" href="${esc(safeUrl(p.buttonUrl))}">${esc(p.buttonText)}</a>` : ''}
            ${p.secondaryText ? `<a class="pc-btn ghost" href="${esc(safeUrl(p.secondaryUrl))}">${esc(p.secondaryText)}</a>` : ''}
          </div>
        </div>
        ${p.image ? `<img class="pc-hero-img" src="${esc(p.image)}" alt="" loading="lazy">` : ''}
      </div>`,
  },

  heading: {
    label: 'Heading', icon: 'heading', category: 'Basic',
    defaults: { text: 'Section heading', level: 'h2', align: 'left', pad: 'sm' },
    fields: [
      { key: 'text', label: 'Text', type: 'text', ai: true },
      { key: 'level', label: 'Level', type: 'select', options: ['h1', 'h2', 'h3', 'h4'] },
      { key: 'align', label: 'Alignment', type: 'select', options: ['left', 'center', 'right'] },
    ],
    render: (p) => {
      const tag = ['h1', 'h2', 'h3', 'h4'].includes(p.level) ? p.level : 'h2';
      return `<${tag} class="pc-heading" style="text-align:${esc(p.align)}">${esc(p.text)}</${tag}>`;
    },
  },

  text: {
    label: 'Text', icon: 'text', category: 'Basic',
    defaults: { body: 'Write your paragraph here. Supports **bold**, *italic*, [links](https://example.com) and - bullet lists.', align: 'left', pad: 'sm' },
    fields: [
      { key: 'body', label: 'Body (markdown)', type: 'textarea', rows: 8, ai: true },
      { key: 'align', label: 'Alignment', type: 'select', options: ['left', 'center', 'right'] },
    ],
    render: (p) => `<div class="pc-prose" style="text-align:${esc(p.align)}">${md(p.body)}</div>`,
  },

  image: {
    label: 'Image', icon: 'image', category: 'Media',
    defaults: { src: '', alt: '', caption: '', rounded: 'yes' },
    fields: [
      { key: 'src', label: 'Image', type: 'image' },
      { key: 'alt', label: 'Alt text', type: 'text' },
      { key: 'caption', label: 'Caption', type: 'text' },
      { key: 'rounded', label: 'Rounded corners', type: 'select', options: ['yes', 'no'] },
    ],
    render: (p) =>
      p.src
        ? `<figure class="pc-figure ${p.rounded === 'yes' ? 'rounded' : ''}"><img src="${esc(p.src)}" alt="${esc(p.alt)}" loading="lazy">${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ''}</figure>`
        : `<div class="pc-placeholder">Choose an image in the inspector</div>`,
  },

  button: {
    label: 'Button', icon: 'mouse-pointer-click', category: 'Basic',
    defaults: { text: 'Click me', url: '#', style: 'solid', align: 'left', pad: 'sm' },
    fields: [
      { key: 'text', label: 'Label', type: 'text' },
      { key: 'url', label: 'Link', type: 'text' },
      { key: 'style', label: 'Style', type: 'select', options: ['solid', 'ghost'] },
      { key: 'align', label: 'Alignment', type: 'select', options: ['left', 'center', 'right'] },
    ],
    render: (p) => `<div style="text-align:${esc(p.align)}"><a class="pc-btn ${p.style === 'ghost' ? 'ghost' : ''}" href="${esc(safeUrl(p.url))}">${esc(p.text)}</a></div>`,
  },

  features: {
    label: 'Features grid', icon: 'layout-grid', category: 'Layout',
    defaults: {
      title: 'Why choose us', intro: '',
      items: 'Fast | Pages load in a blink on any device.\nFlexible | Rearrange sections with drag and drop.\nYours | Content lives in your GitHub repository.',
      columns: '3',
    },
    fields: [
      { key: 'title', label: 'Title', type: 'text', ai: true },
      { key: 'intro', label: 'Intro', type: 'textarea', ai: true },
      { key: 'items', label: 'Items (one per line: Title | Description)', type: 'textarea', rows: 7, ai: true },
      { key: 'columns', label: 'Columns', type: 'select', options: ['2', '3', '4'] },
    ],
    render: (p) => `
      ${p.title ? `<h2 class="pc-heading">${esc(p.title)}</h2>` : ''}
      ${p.intro ? `<p class="pc-lead">${esc(p.intro)}</p>` : ''}
      <div class="pc-grid cols-${esc(p.columns)}">
        ${pairs(p.items).map(([t, d], i) => `<div class="pc-card"><span class="pc-num">${String(i + 1).padStart(2, '0')}</span><h3>${esc(t)}</h3>${d ? `<p>${esc(d)}</p>` : ''}</div>`).join('')}
      </div>`,
  },

  cta: {
    label: 'Call to action', icon: 'megaphone', category: 'Layout',
    defaults: { title: 'Ready to start?', text: 'Tell visitors what to do next.', buttonText: 'Contact us', buttonUrl: 'mailto:hello@example.com', bg: 'accent', pad: 'lg' },
    fields: [
      { key: 'title', label: 'Title', type: 'text', ai: true },
      { key: 'text', label: 'Text', type: 'textarea', ai: true },
      { key: 'buttonText', label: 'Button', type: 'text' },
      { key: 'buttonUrl', label: 'Link', type: 'text' },
    ],
    render: (p) => `<div class="pc-cta"><div><h2>${esc(p.title)}</h2>${p.text ? `<p>${esc(p.text)}</p>` : ''}</div>${p.buttonText ? `<a class="pc-btn invert" href="${esc(safeUrl(p.buttonUrl))}">${esc(p.buttonText)}</a>` : ''}</div>`,
  },

  quote: {
    label: 'Testimonial', icon: 'quote', category: 'Content',
    defaults: { text: 'This changed how our team ships content. We publish in minutes, not days.', author: 'Ada Lovelace', role: 'Founder, Analytical Co.' },
    fields: [
      { key: 'text', label: 'Quote', type: 'textarea', ai: true },
      { key: 'author', label: 'Author', type: 'text' },
      { key: 'role', label: 'Role / company', type: 'text' },
    ],
    render: (p) => `<blockquote class="pc-quote"><p>“${esc(p.text)}”</p><footer><strong>${esc(p.author)}</strong>${p.role ? ` · ${esc(p.role)}` : ''}</footer></blockquote>`,
  },

  gallery: {
    label: 'Gallery', icon: 'images', category: 'Media',
    defaults: { images: '', columns: '3' },
    fields: [
      { key: 'images', label: 'Image URLs (one per line)', type: 'textarea', rows: 6 },
      { key: 'columns', label: 'Columns', type: 'select', options: ['2', '3', '4'] },
    ],
    render: (p) => {
      const imgs = lines(p.images);
      return imgs.length
        ? `<div class="pc-gallery cols-${esc(p.columns)}">${imgs.map((u) => `<img src="${esc(u)}" alt="" loading="lazy">`).join('')}</div>`
        : `<div class="pc-placeholder">Add image URLs in the inspector</div>`;
    },
  },

  video: {
    label: 'Video', icon: 'play', category: 'Media',
    defaults: { url: '', caption: '' },
    fields: [
      { key: 'url', label: 'YouTube or Vimeo URL', type: 'text' },
      { key: 'caption', label: 'Caption', type: 'text' },
    ],
    render: (p) => {
      let src = '';
      const yt = String(p.url).match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/);
      const vm = String(p.url).match(/vimeo\.com\/(\d+)/);
      if (yt) src = `https://www.youtube-nocookie.com/embed/${yt[1]}`;
      else if (vm) src = `https://player.vimeo.com/video/${vm[1]}`;
      return src
        ? `<figure class="pc-video"><iframe src="${src}" title="Video" allowfullscreen loading="lazy"></iframe>${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ''}</figure>`
        : `<div class="pc-placeholder">Paste a YouTube or Vimeo link</div>`;
    },
  },

  faq: {
    label: 'FAQ', icon: 'circle-help', category: 'Content',
    defaults: { title: 'Frequently asked questions', items: 'How do I edit my site? | Open /admin, drag blocks, then publish.\nWhere is my content stored? | As JSON files in your GitHub repository.' },
    fields: [
      { key: 'title', label: 'Title', type: 'text' },
      { key: 'items', label: 'Questions (one per line: Question | Answer)', type: 'textarea', rows: 7, ai: true },
    ],
    render: (p) => `${p.title ? `<h2 class="pc-heading">${esc(p.title)}</h2>` : ''}<div class="pc-faq">${pairs(p.items).map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a || '')}</p></details>`).join('')}</div>`,
  },

  stats: {
    label: 'Stats', icon: 'chart-no-axes-column', category: 'Content',
    defaults: { items: '120+ | Happy clients\n4.9 | Average rating\n24h | Support response' },
    fields: [{ key: 'items', label: 'Stats (one per line: Value | Label)', type: 'textarea', rows: 5, ai: true }],
    render: (p) => `<div class="pc-stats">${pairs(p.items).map(([v, l]) => `<div><strong>${esc(v)}</strong><span>${esc(l || '')}</span></div>`).join('')}</div>`,
  },

  spacer: {
    label: 'Spacer', icon: 'move-vertical', category: 'Basic',
    defaults: { size: '48', pad: 'sm' },
    fields: [{ key: 'size', label: 'Height (px)', type: 'number' }],
    render: (p) => `<div style="height:${Math.max(0, Math.min(400, Number(p.size) || 0))}px"></div>`,
  },

  divider: {
    label: 'Divider', icon: 'minus', category: 'Basic',
    defaults: { pad: 'sm' }, fields: [],
    render: () => `<hr class="pc-hr">`,
  },

  html: {
    label: 'Custom HTML', icon: 'code', category: 'Advanced',
    defaults: { code: '<p>Custom <strong>HTML</strong> goes here.</p>' },
    fields: [{ key: 'code', label: 'HTML (rendered as-is)', type: 'code', rows: 10 }],
    render: (p) => `<div class="pc-html">${p.code || ''}</div>`,
  },
};

export function renderBlock(block) {
  const def = BLOCKS[block.type];
  if (!def) return '';
  const p = { ...COMMON_DEFAULTS, ...def.defaults, ...(block.props || {}) };
  const id = p.anchor ? ` id="${esc(p.anchor)}"` : '';
  return `<section class="pc-block pc-${block.type} bg-${esc(p.bg)} pad-${esc(p.pad)}"${id}><div class="pc-inner w-${esc(p.width)}">${def.render(p)}</div></section>`;
}

export function renderPage(page) {
  return (page.blocks || []).map(renderBlock).join('\n');
}

export function newBlock(type, props = {}) {
  const def = BLOCKS[type];
  return { id: 'b' + Math.random().toString(36).slice(2, 9), type, props: { ...COMMON_DEFAULTS, ...def.defaults, ...props } };
}

// Applies site theme settings to a root element as CSS variables
export function applyTheme(el, site = {}) {
  const t = site.theme || {};
  if (t.accent) el.style.setProperty('--pc-accent', t.accent);
  if (t.text) el.style.setProperty('--pc-text', t.text);
  if (t.bg) el.style.setProperty('--pc-bg', t.bg);
  if (t.radius != null) el.style.setProperty('--pc-radius', t.radius + 'px');
  if (t.font) el.style.setProperty('--pc-font', t.font);
  if (t.headingFont) el.style.setProperty('--pc-heading-font', t.headingFont);
}
