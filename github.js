import { store } from '../assets/store.js';
// Minimal GitHub REST client for a Git-based CMS. Runs entirely in the browser.
// Uses a fine-grained personal access token with "Contents: Read and write" on one repo.

const KEY = 'pc:github';
export const getConfig = () => ({ owner: '', repo: '', branch: 'main', token: '', root: '', ...JSON.parse(store.get(KEY) || '{}') });
export const saveConfig = (c) => store.set(KEY, JSON.stringify(c));
export const isConfigured = (c = getConfig()) => !!(c.owner && c.repo && c.token);

// Path inside the repo where the site lives ('' for repo root, or e.g. 'docs')
const p = (c, path) => [c.root?.replace(/^\/|\/$/g, ''), path].filter(Boolean).join('/');

async function api(c, path, opts = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...opts,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${c.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { const j = await res.json(); if (j.message) msg = `${res.status}: ${j.message}`; } catch {}
    const err = new Error(msg); err.status = res.status; throw err;
  }
  return res.status === 204 ? null : res.json();
}

export function toBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function fromBase64(b64) {
  const bin = atob(b64.replace(/\n/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}

export async function testConnection(c = getConfig()) {
  const repo = await api(c, `/repos/${c.owner}/${c.repo}`);
  const canPush = repo.permissions ? repo.permissions.push : true;
  await api(c, `/repos/${c.owner}/${c.repo}/branches/${encodeURIComponent(c.branch)}`);
  return { repo, canPush };
}

async function readJSON(c, path) {
  const f = await api(c, `/repos/${c.owner}/${c.repo}/contents/${p(c, path)}?ref=${encodeURIComponent(c.branch)}`);
  return JSON.parse(fromBase64(f.content));
}

// Pull site.json + all pages from the repo
export async function pullContent(c = getConfig()) {
  const site = await readJSON(c, 'content/site.json');
  let files = [];
  try { files = await api(c, `/repos/${c.owner}/${c.repo}/contents/${p(c, 'content/pages')}?ref=${encodeURIComponent(c.branch)}`); } catch (e) { if (e.status !== 404) throw e; }
  const pages = {};
  await Promise.all(files.filter((f) => f.name.endsWith('.json')).map(async (f) => {
    const page = await readJSON(c, `content/pages/${f.name}`);
    pages[page.slug || f.name.replace(/\.json$/, '')] = page;
  }));
  return { site, pages };
}

// Commit many files (and deletions) as ONE commit using the Git Data API.
// files: [{ path, content (utf-8 string) | base64, encoding? }], deletes: [path]
export async function commitFiles(c, files, deletes, message) {
  const base = `/repos/${c.owner}/${c.repo}`;
  const ref = await api(c, `${base}/git/ref/heads/${encodeURIComponent(c.branch)}`);
  const parentSha = ref.object.sha;
  const parent = await api(c, `${base}/git/commits/${parentSha}`);

  const tree = [];
  for (const f of files) {
    const blob = await api(c, `${base}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify(f.encoding === 'base64' ? { content: f.content, encoding: 'base64' } : { content: toBase64(f.content), encoding: 'base64' }),
    });
    tree.push({ path: p(c, f.path), mode: '100644', type: 'blob', sha: blob.sha });
  }
  // Only delete files that exist, otherwise the tree API errors
  for (const d of deletes) {
    try {
      await api(c, `${base}/contents/${p(c, d)}?ref=${encodeURIComponent(c.branch)}`);
      tree.push({ path: p(c, d), mode: '100644', type: 'blob', sha: null });
    } catch (e) { if (e.status !== 404) throw e; }
  }
  if (!tree.length) return null;

  const newTree = await api(c, `${base}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: parent.tree.sha, tree }) });
  const commit = await api(c, `${base}/git/commits`, { method: 'POST', body: JSON.stringify({ message, tree: newTree.sha, parents: [parentSha] }) });
  await api(c, `${base}/git/refs/heads/${encodeURIComponent(c.branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
  return commit;
}

// Upload an image to content/media and return its site-relative path
export async function uploadMedia(c, file) {
  const b64 = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
  const clean = file.name.toLowerCase().replace(/[^a-z0-9.\-_]+/g, '-');
  const path = `content/media/${Date.now().toString(36)}-${clean}`;
  await api(c, `/repos/${c.owner}/${c.repo}/contents/${p(c, path)}`, {
    method: 'PUT',
    body: JSON.stringify({ message: `Upload ${clean} via Pagecraft`, content: b64, branch: c.branch }),
  });
  return path;
}

export const rawUrl = (c, path) => `https://raw.githubusercontent.com/${c.owner}/${c.repo}/${c.branch}/${p(c, path)}`;
export const pagesUrl = (c) => (c.owner && c.repo ? (c.repo.toLowerCase() === `${c.owner.toLowerCase()}.github.io` ? `https://${c.repo}/` : `https://${c.owner}.github.io/${c.repo}/`) : '');
