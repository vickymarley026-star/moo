# Pagecraft CMS

A Git-based website CMS with a **drag-and-drop page builder** and an **AI prompt builder**. It runs entirely in the browser, stores content as JSON in your GitHub repository, and is hosted free on **GitHub Pages**. No server, database, or build step.

```
your-repo/
├── index.html            ← public website (renders the JSON content)
├── admin/                ← the CMS editor  →  https://you.github.io/repo/admin/
│   ├── index.html
│   ├── admin.js          ← editor: canvas, drag & drop, inspector, pages, publish
│   ├── ai.js             ← AI providers + prompt builder
│   ├── github.js         ← GitHub API client (single-commit publishing)
│   └── admin.css
├── assets/
│   ├── blocks.js         ← block registry, shared by the site and the editor
│   ├── site.js           ← public site router/renderer
│   └── site.css
├── content/
│   ├── site.json         ← site name, theme, navigation
│   ├── pages/*.json      ← one file per page
│   └── media/            ← uploaded images
└── .nojekyll
```

## Features

**Page builder**
- 14 blocks: Hero, Heading, Text (markdown), Image, Button, Features grid, Call to action, Testimonial, Gallery, Video (YouTube/Vimeo), FAQ, Stats, Spacer, Divider, Custom HTML
- Drag blocks from the palette onto the canvas and drag to reorder (SortableJS, works on touch)
- Live WYSIWYG canvas with desktop / tablet / mobile preview
- Inspector for content and style (background, spacing, width, anchor ID)
- Undo / redo, duplicate, delete, and keyboard shortcuts
- Multiple pages, navigation ordering, home page, SEO descriptions
- Theme: accent, background, and text colours, corner radius, font pairs
- Image upload straight into `content/media/` in your repo
- Autosave to the browser, plus a draft preview (`View site` opens `?draft=1`)

**AI prompt builder**
- Structured form for topic, audience, goal, tone, length, ordered blocks, keywords, language, and extra instructions
- Live, editable prompt preview that includes the exact JSON schema of your blocks
- Modes: **Full page**, **Sections**, and **Rewrite** (improve the selected block)
- Per-field **AI** buttons and an "Improve this block" box in the inspector
- Providers: OpenAI, Anthropic (Claude), Google Gemini, OpenRouter, or any OpenAI-compatible endpoint (Ollama, LM Studio, Groq…)
- **No key? No problem:** copy the prompt into ChatGPT or Claude and paste the reply back in
- Generated blocks can be dragged onto the page, inserted all at once, or used to replace the page
- Built-in and saved prompt templates

**GitHub publishing**
- Every publish is **one commit** (Git Data API) containing all changed pages, `site.json`, and deletions
- Pull content from GitHub to sync between computers
- Export / import all content as JSON

## Setup (about 5 minutes)

1. **Create a repository** on GitHub (for example `my-website`) and upload every file in this folder. You can also push it from your machine:
   ```bash
   git remote add origin https://github.com/<you>/my-website.git
   git push -u origin main
   ```
2. **Turn on GitHub Pages:** go to Settings → Pages → Source: *Deploy from a branch* → Branch `main`, folder `/ (root)` → Save.
   Your site will appear at `https://<you>.github.io/my-website/`.
3. **Create a token:** go to [GitHub → Settings → Developer settings → Fine-grained tokens](https://github.com/settings/personal-access-tokens/new).
   - Repository access: **Only select repositories** → `my-website`
   - Permissions → Repository → **Contents: Read and write**
4. **Open the editor** at `https://<you>.github.io/my-website/admin/`, click **Settings → GitHub**, enter owner, repo, branch, and token, then click **Test connection**.
5. (Optional) **Settings → AI**: choose a provider and paste your API key.
6. Build your pages and click **Publish**. GitHub Pages redeploys in about a minute.

> If your site lives in a sub-folder such as `/docs`, put it in **Site folder in repo**.

### Run locally

```bash
python3 -m http.server 8000
# site:   http://localhost:8000/
# editor: http://localhost:8000/admin/
```
(Opening the files directly with `file://` won't work because browsers block `fetch` there.)

## Security notes

- Your GitHub token and AI key are stored **only in your browser's localStorage** and are sent only to GitHub or your AI provider. They are never committed.
- `/admin` is public, but it can't change anything without a token. Use a fine-grained token limited to this one repository.
- AI keys used from the browser can be seen by anyone using that browser. For a shared or team setup, put the AI call behind a small proxy (Cloudflare Worker or Vercel function) and set it as the **Custom (OpenAI-compatible)** base URL.
- The **Custom HTML** block renders raw HTML. Only editors with your token can publish it.

## Adding your own block

Add an entry to `BLOCKS` in `assets/blocks.js`, and it shows up in the palette, inspector, public site, and AI schema automatically:

```js
pricing: {
  label: 'Pricing', icon: 'badge-dollar-sign', category: 'Content',
  defaults: { plans: 'Starter | ₦5,000 | For individuals\nPro | ₦15,000 | For teams' },
  fields: [{ key: 'plans', label: 'Plans (Name | Price | Note)', type: 'textarea', ai: true }],
  render: (p) => `<div class="pc-grid cols-3">${p.plans.split('\n').map(l => {
    const [n, price, note] = l.split('|').map(s => s.trim());
    return `<div class="pc-card"><h3>${esc(n)}</h3><strong>${esc(price)}</strong><p>${esc(note)}</p></div>`;
  }).join('')}</div>`,
},
```

Field types: `text`, `textarea`, `select` (with `options`), `number`, `color`, `image`, `code`. Set `ai: true` to show an AI button next to the field. Icons come from [Lucide](https://lucide.dev/icons).

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl/Cmd + Z | Undo |
| Ctrl/Cmd + Shift + Z or Ctrl + Y | Redo |
| Ctrl/Cmd + D | Duplicate selected block |
| Delete / Backspace | Delete selected block |
| Ctrl/Cmd + S | Publish |
| Esc | Deselect |

## Content format

```json
{
  "slug": "home",
  "title": "Home",
  "description": "SEO description",
  "blocks": [
    { "id": "b1", "type": "hero", "props": { "title": "Hello", "bg": "none", "pad": "xl" } }
  ]
}
```

Because content is plain JSON in Git, you get full version history, pull-request reviews, and rollbacks for free.
