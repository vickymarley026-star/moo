import { store } from '../assets/store.js';
// AI provider layer + prompt builder logic. Keys stay in this browser.
import { BLOCKS, COMMON_FIELDS } from '../assets/blocks.js';

const KEY = 'pc:ai';
export const PROVIDERS = {
  openai: { label: 'OpenAI', model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com/v1', keyHelp: 'https://platform.openai.com/api-keys' },
  anthropic: { label: 'Anthropic (Claude)', model: 'claude-sonnet-4-5', baseUrl: 'https://api.anthropic.com/v1', keyHelp: 'https://console.anthropic.com/settings/keys' },
  gemini: { label: 'Google Gemini', model: 'gemini-2.5-flash', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', keyHelp: 'https://aistudio.google.com/apikey' },
  openrouter: { label: 'OpenRouter', model: 'openai/gpt-4o-mini', baseUrl: 'https://openrouter.ai/api/v1', keyHelp: 'https://openrouter.ai/keys' },
  compatible: { label: 'Custom (OpenAI-compatible)', model: '', baseUrl: 'http://localhost:11434/v1', keyHelp: '' },
};
export const getConfig = () => ({ provider: 'openai', apiKey: '', model: '', baseUrl: '', temperature: 0.7, ...JSON.parse(store.get(KEY) || '{}') });
export const saveConfig = (c) => store.set(KEY, JSON.stringify(c));
export const isConfigured = (c = getConfig()) => !!(c.apiKey || c.provider === 'compatible');

export async function complete(system, user, cfg = getConfig()) {
  const prov = PROVIDERS[cfg.provider] || PROVIDERS.openai;
  const model = cfg.model || prov.model;
  const baseUrl = (cfg.baseUrl || prov.baseUrl).replace(/\/$/, '');
  const temperature = Number(cfg.temperature ?? 0.7);
  let res, data;

  if (cfg.provider === 'anthropic') {
    res = await fetch(`${baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model, max_tokens: 4096, temperature, system, messages: [{ role: 'user', content: user }] }),
    });
    data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || res.statusText);
    return data.content?.map((c) => c.text || '').join('') || '';
  }

  if (cfg.provider === 'gemini') {
    res = await fetch(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature, responseMimeType: 'application/json' },
      }),
    });
    data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || res.statusText);
    return data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  }

  // OpenAI, OpenRouter, and any OpenAI-compatible endpoint (Ollama, LM Studio, Groq, Together…)
  res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) },
    body: JSON.stringify({
      model, temperature,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      ...(cfg.provider === 'openai' ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `${res.status} ${res.statusText}`);
  return data.choices?.[0]?.message?.content || '';
}

// Pull the first JSON object/array out of a model response (handles ```json fences and chatter)
export function extractJSON(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const src = fenced ? fenced[1] : text;
  const start = src.search(/[[{]/);
  if (start < 0) throw new Error('No JSON found in the AI response');
  const open = src[start], close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) return JSON.parse(src.slice(start, i + 1));
  }
  throw new Error('AI response JSON was incomplete');
}

// Turn arbitrary parsed JSON into a clean list of {type, props}
export function normalizeBlocks(json) {
  const arr = Array.isArray(json) ? json : json.blocks || json.sections || (json.type ? [json] : []);
  return arr
    .filter((b) => b && BLOCKS[b.type])
    .map((b) => {
      const def = BLOCKS[b.type];
      const allowed = new Set([...Object.keys(def.defaults), ...COMMON_FIELDS.map((f) => f.key)]);
      const props = {};
      for (const [k, v] of Object.entries(b.props || {})) if (allowed.has(k)) props[k] = Array.isArray(v) ? v.join('\n') : String(v);
      return { type: b.type, props };
    });
}

// ---------- Prompt builder ----------
export const TONES = ['Professional', 'Friendly', 'Bold', 'Playful', 'Luxurious', 'Minimal', 'Technical', 'Inspirational'];
export const LENGTHS = { short: 'concise — headlines under 8 words, body under 30 words', medium: 'balanced — clear headlines, 1–3 sentence descriptions', long: 'detailed — richer descriptions, 3–5 sentences where useful' };

export function blockSchema(types) {
  return types.map((t) => {
    const d = BLOCKS[t];
    const fields = d.fields
      .filter((f) => f.type !== 'image')
      .map((f) => `    "${f.key}": ${f.options ? f.options.map((o) => `"${o}"`).join(' | ') : 'string'}  // ${f.label}`)
      .join('\n');
    return `- "${t}" (${d.label})\n${fields || '    (no fields)'}`;
  }).join('\n');
}

export const DEFAULT_TEMPLATES = [
  { name: 'Landing page — local business', mode: 'page', topic: 'A family-owned bakery in Lagos that sells fresh bread, pastries and custom cakes', audience: 'Local families and office workers', goal: 'Order a custom cake on WhatsApp', tones: ['Friendly'], length: 'medium', sections: ['hero', 'features', 'stats', 'quote', 'faq', 'cta'], keywords: 'fresh, handmade, same-day delivery', extra: '' },
  { name: 'SaaS product launch', mode: 'page', topic: 'A project management app for small remote teams', audience: 'Startup founders and team leads', goal: 'Start a free 14-day trial', tones: ['Professional', 'Bold'], length: 'medium', sections: ['hero', 'stats', 'features', 'quote', 'faq', 'cta'], keywords: 'async, simple, integrations', extra: '' },
  { name: 'Personal portfolio', mode: 'page', topic: 'A freelance product designer specialising in mobile apps', audience: 'Hiring managers and startup founders', goal: 'Book an intro call', tones: ['Minimal', 'Friendly'], length: 'short', sections: ['hero', 'text', 'features', 'quote', 'cta'], keywords: '', extra: 'Write in first person.' },
  { name: 'FAQ section only', mode: 'section', topic: '', audience: '', goal: '', tones: ['Friendly'], length: 'short', sections: ['faq'], keywords: '', extra: 'Write 6 questions.' },
];

export function buildPrompt(o, site) {
  const types = o.sections.length ? o.sections : ['hero', 'features', 'cta'];
  const system = [
    'You are an expert website copywriter and information architect working inside a block-based CMS.',
    'You ONLY reply with valid JSON. No markdown fences, no commentary.',
  ].join(' ');

  const lines = [];
  lines.push(o.mode === 'page'
    ? `Create the content for a complete web page made of these blocks, in this order: ${types.join(', ')}.`
    : `Create ${types.length > 1 ? 'these page sections' : 'one page section'}: ${types.join(', ')}.`);
  if (site?.name) lines.push(`Website: ${site.name}${site.tagline ? ` — ${site.tagline}` : ''}`);
  if (o.topic) lines.push(`About: ${o.topic}`);
  if (o.audience) lines.push(`Target audience: ${o.audience}`);
  if (o.goal) lines.push(`Primary goal / call to action: ${o.goal}`);
  if (o.tones?.length) lines.push(`Tone of voice: ${o.tones.join(', ').toLowerCase()}`);
  lines.push(`Length: ${LENGTHS[o.length] || LENGTHS.medium}`);
  if (o.keywords) lines.push(`Work in these keywords naturally: ${o.keywords}`);
  if (o.language && o.language !== 'English') lines.push(`Write all copy in ${o.language}.`);
  if (o.extra) lines.push(`Additional instructions: ${o.extra}`);
  lines.push('');
  lines.push('Return JSON in exactly this shape:');
  lines.push('{ "blocks": [ { "type": "<block type>", "props": { ... } } ] }');
  lines.push('');
  lines.push('Available block types and their props:');
  lines.push(blockSchema(types));
  lines.push('');
  lines.push('Optional style props for any block: "bg": "none" | "subtle" | "accent" | "dark", "pad": "sm" | "md" | "lg" | "xl".');
  lines.push('Rules: list fields use one item per line separated by "\\n", with " | " between parts. Use "#contact" style anchors or mailto: links for buttons. Never invent statistics that sound like verified facts unless the user provided them; use plausible placeholders the owner can edit.');
  return { system, user: lines.join('\n') };
}

export function buildRewritePrompt(block, instruction) {
  const d = BLOCKS[block.type];
  return {
    system: 'You are an expert website copywriter. You ONLY reply with valid JSON, no commentary.',
    user: `Here is a "${block.type}" (${d.label}) block from a website, as JSON:\n${JSON.stringify({ type: block.type, props: block.props }, null, 2)}\n\nInstruction: ${instruction}\n\nReturn the full updated block as JSON in the same shape { "type": "${block.type}", "props": { ... } }. Keep keys the same, keep image URLs and links unless asked to change them. List fields use one item per line with " | " separators.`,
  };
}

export function buildFieldPrompt(block, fieldKey, instruction) {
  return {
    system: 'You are an expert website copywriter. Reply with JSON only: {"value": "..."}',
    user: `Block type: ${block.type}\nField: ${fieldKey}\nCurrent value:\n${block.props[fieldKey] || '(empty)'}\n\nOther fields for context: ${JSON.stringify(block.props)}\n\nTask: ${instruction}\nReturn {"value": "<new text>"}.`,
  };
}
