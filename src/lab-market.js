// Demand from outside the room: what public sources say people are looking for. Two ways in.
//
//   A Google Trends export (the CSV the Trends page downloads): read here, by arithmetic, into which searches are rising or falling.
//   A market read: the assistant searches the public web (Google Trends coverage, Shopify's public reports and trend posts, Pinterest and
//   Lyst reports, trade press, market-research summaries) for the room's categories and returns what it found, each line with the page it
//   came from. A line whose source was not among the pages the assistant actually opened or was shown is dropped: nothing is taken on trust.
//
//   parseTrendsCsv(text)             an interest-over-time export or a related-queries export → [{ term, direction, changePct, basis, peak }]
//   readMarket({ categories, terms, region, today })   the assistant's read → { summary, signals, consulted, model }
//   marketRead(signals)              signals → rising, falling and steady, newest and strongest first
//   marketDigest(read)               that, cut down for the assistant that drafts a line plan
import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { AI_MODEL } from './ai.js';
import { csvCells, categoryOf } from './lab-sales.js';
import { categoryLabel } from './lab.js';

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const DIRECTIONS = ['rising', 'steady', 'falling'];
export const RISE = 15; // a search is rising or falling when it moved this many percent
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const mean = a => (a.length ? a.reduce((n, v) => n + v, 0) / a.length : 0);

// ---- a Google Trends export ----------------------------------------------------------------------------------------------------------------------
// Interest over time ("multiTimeline.csv"): a few lines of preamble, then a header "Week,term: (Region),…" and a row a week, a month or a day,
// each value 0 to 100 (or "<1"). Related queries ("relatedQueries.csv"): TOP and RISING sections of "query,value", where a rising value is a
// percentage or the word Breakout.
export function parseTrendsCsv(text) {
  const cells = csvCells(text); if (!cells.length) return { ok: false, error: 'That file is empty.' };
  const at = cells.findIndex(r => /^(week|month|day|date|time)$/i.test(String(r[0]).trim()) && r.length > 1);
  if (at >= 0) {
    const head = cells[at], step = /week/i.test(head[0]) ? 'week' : /month/i.test(head[0]) ? 'month' : 'day', k = step === 'week' ? 4 : step === 'month' ? 3 : 28, year = step === 'week' ? 52 : step === 'month' ? 12 : 365;
    const rows = cells.slice(at + 1).filter(r => /^\d{4}-\d{2}/.test(String(r[0]).trim())); if (rows.length < k * 2) return { ok: false, error: 'That export is too short to say which way a search is going. Download a longer period from Google Trends (12 months or more).' };
    const out = [];
    for (let c = 1; c < head.length; c++) {
      const m = /^(.*?)(?::\s*\((.*)\))?$/.exec(String(head[c]).trim()), term = clip(m?.[1], 80), region = clip(m?.[2], 60); if (!term) continue;
      const v = rows.map(r => { const s = String(r[c] ?? '').trim(); return s.startsWith('<') ? 0.5 : Number(s) || 0; }), n = v.length, recent = mean(v.slice(n - k));
      // against the same weeks a year earlier when the export reaches that far (a seasonal search is not "falling" in its off season), else the stretch before
      const yoy = n >= year + k, before = yoy ? mean(v.slice(n - k - year, n - year)) : mean(v.slice(Math.max(0, n - k * 4), n - k));
      const changePct = before > 0 ? Math.round(((recent - before) / before) * 100) : recent > 0 ? 100 : 0, direction = changePct >= RISE ? 'rising' : changePct <= -RISE ? 'falling' : 'steady';
      let peak = null; if (n >= year) { const by = new Map(); rows.forEach((r, i) => { const mo = Number(String(r[0]).slice(5, 7)); if (!by.has(mo)) by.set(mo, []); by.get(mo).push(v[i]); }); peak = MONTHS[[...by].sort((a, b) => mean(b[1]) - mean(a[1]))[0][0] - 1]; }
      out.push({ term, region, direction, changePct, basis: yoy ? 'against the same weeks a year earlier' : 'against the months before', peak, from: String(rows[0][0]).slice(0, 10), to: String(rows[n - 1][0]).slice(0, 10) });
    }
    return out.length ? { ok: true, kind: 'interest', rows: out } : { ok: false, error: 'No search terms were found in that export.' };
  }
  const rising = cells.findIndex(r => /^rising$/i.test(String(r[0]).trim()));
  if (rising >= 0) {
    const out = [];
    for (const r of cells.slice(rising + 1)) { const term = clip(r[0], 80), val = String(r[1] ?? '').trim(); if (!term || /^(top|rising)$/i.test(term)) break; if (!val) continue;
      const breakout = /breakout/i.test(val), pct = breakout ? null : Number(val.replace(/[^0-9.\-]/g, '')) || null; out.push({ term, region: '', direction: 'rising', changePct: pct, basis: breakout ? 'a breakout search on Google Trends' : 'a rising related search on Google Trends', peak: null, from: null, to: null }); }
    return out.length ? { ok: true, kind: 'related', rows: out.slice(0, 25) } : { ok: false, error: 'That export has no rising searches in it.' };
  }
  return { ok: false, error: 'That does not look like a Google Trends export. On trends.google.com, search your terms and use the download arrow on "Interest over time" or "Related queries".' };
}
// a Trends row as a signal we keep
export const trendSignal = r => ({ term: r.term, category: categoryOf(r.term), direction: r.direction, changePct: r.changePct,
  what: `${r.changePct == null ? 'Breakout' : `${r.changePct > 0 ? 'Up' : r.changePct < 0 ? 'Down' : 'Flat'}${r.changePct ? ` ${Math.abs(r.changePct)}%` : ''}`} ${r.basis}${r.region ? ` in ${r.region}` : ''}${r.peak ? `; strongest in ${r.peak}` : ''}.`,
  sourceName: 'Google Trends (your export)', sourceUrl: 'https://trends.google.com/trends/explore?q=' + encodeURIComponent(r.term), published: r.to || '', kind: 'search', peak: r.peak || '' });

// ---- a market read -------------------------------------------------------------------------------------------------------------------------------
const MARKET_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'signals', 'notes'],
  properties: {
    summary: { type: 'string', description: 'Two or three plain sentences: what the public sources say is moving in these categories right now' },
    signals: { type: 'array', maxItems: 16, items: { type: 'object', additionalProperties: false, required: ['term', 'category', 'direction', 'what', 'sourceName', 'sourceUrl', 'published', 'kind'],
      properties: { term: { type: 'string', description: 'The product, style, material, colour or search the signal is about, in a shopper\'s words' }, category: { type: 'string', description: 'The category it belongs to, from the list given, or empty' },
        direction: { type: 'string', enum: DIRECTIONS }, what: { type: 'string', description: 'One sentence: what the page says, with its figure when it publishes one. Never a figure the page does not state.' },
        sourceName: { type: 'string', description: 'Who published it: Google Trends, Shopify, Pinterest Predicts, Lyst, Business of Fashion…' }, sourceUrl: { type: 'string', description: 'The exact page it came from' },
        published: { type: 'string', description: 'When the page was published or the period it covers, as YYYY-MM or YYYY-MM-DD; empty when the page does not say' },
        kind: { type: 'string', enum: ['search', 'retail', 'report', 'social', 'press'] } } } },
    notes: { type: 'string', description: 'What could not be found, and how recent the evidence is' }
  }
};
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
// Live path: Claude with web search and fetch. Fixture path (AI_FIXTURE): the fixture file's "market" object, or a small made-up read marked as such.
// What one piece of the assistant's work says it is doing, in words for the person waiting: a search it is about to run, a page it is about
// to open. null for anything else (its own notes, the results coming back). Pure, so it can be checked without the assistant.
export function stepOf(block) {
  if (block?.type !== 'server_tool_use') return null;
  if (block.name === 'web_search') { const q = clip(block.input?.query, 90); return { kind: 'search', label: q ? `Searching: ${q}` : 'Searching public sources' }; }
  if (block.name === 'web_fetch') { let host = ''; try { host = new URL(String(block.input?.url || '')).hostname.replace(/^www\./, ''); } catch {} return { kind: 'page', label: host ? `Reading ${clip(host, 60)}` : 'Reading a page it found' }; }
  if (block.name === 'code_execution') return { kind: 'sort', label: 'Searching and sorting through the results' };
  return null;
}
// Keeps count as the assistant works and tells onStep each time it starts something new: { label, searches, pages }. After it has stopped
// searching and written a few hundred characters, it is writing its answer. onStep must never break the read, so its errors are dropped.
export function stepTeller(onStep) {
  let searches = 0, pages = 0, used = false, since = 0, writing = false;
  const say = label => { try { onStep?.({ label, searches, pages }); } catch {} };
  return {
    block(b) { const st = stepOf(b); if (!st) return; used = true; since = 0; writing = false; if (st.kind === 'search') searches += 1; if (st.kind === 'page') pages += 1; say(st.label); },
    text(delta) { since += String(delta || '').length; if (used && !writing && since > 400) { writing = true; say('Writing up what it found'); } },
    counts: () => ({ searches, pages }),
  };
}

// onStep (optional): told what the assistant is doing as it does it, for the page that is waiting (see stepTeller). With it the answer is
// read as it streams, which is also what keeps a two-minute request from timing out; without it the request is made in one piece as before.
export async function readMarket({ categories = [], terms = [], region = 'United States', today = new Date().toISOString().slice(0, 10), onStep = null } = {}) {
  const cats = categories.map(c => clip(c, 40)).filter(Boolean).slice(0, 8), asked = terms.map(t => clip(t, 60)).filter(Boolean).slice(0, 12);
  if (process.env.AI_FIXTURE) {
    const told = stepTeller(onStep); told.block({ type: 'server_tool_use', name: 'web_search', input: { query: `${asked[0] || cats[0] || 'heavyweight tees'} search trend` } }); told.block({ type: 'server_tool_use', name: 'web_fetch', input: { url: 'https://www.example.com/trends' } });
    await new Promise(r => setTimeout(r, Number(process.env.AI_FIXTURE_DELAY_MS || 0)));
    const fx = (() => { try { return JSON.parse(readFileSync(process.env.AI_FIXTURE, 'utf8')).market; } catch { return null; } })();
    if (fx) return { ...fx, consulted: fx.consulted || (fx.signals || []).map(s => s.sourceUrl), model: 'fixture' };
    const first = asked[0] || cats[0] || 'heavyweight tees';
    return { summary: `Fixture read for ${[...cats, ...asked].join(', ') || 'the line'}.`, notes: 'A fixture, not a real read.', model: 'fixture', consulted: ['https://example.com/trends', 'https://example.com/report'],
      signals: [{ term: first, category: categoryOf(first), direction: 'rising', what: `Searches for ${first} are up on last year (fixture).`, sourceName: 'Example Trends', sourceUrl: 'https://example.com/trends', published: today.slice(0, 7), kind: 'search' },
        { term: 'skinny jeans', category: 'bottoms', direction: 'falling', what: 'Retail reports say the shape is still losing share (fixture).', sourceName: 'Example Report', sourceUrl: 'https://example.com/report', published: today.slice(0, 7), kind: 'report' },
        { term: 'invented thing', category: '', direction: 'rising', what: 'A line with a source that was never opened (fixture: it must be dropped).', sourceName: 'Nowhere', sourceUrl: 'https://not-consulted.example.org/x', published: '', kind: 'press' }] };
  }
  const client = new Anthropic();
  const system = `You are a market researcher for an apparel and product studio's line planner. Find what public sources say shoppers are looking for right now in the categories given, so a brand can plan its next line. Today is ${today}. The market is ${region} unless a source says otherwise.

Where to look, in this order:
1. Google Trends: what it and coverage of it say about searches for these products (rising, falling, seasonal), and Google's own trend round-ups.
2. Shopify's public material: its trending-products posts, commerce trend reports and seasonal data it publishes.
3. Other public demand data: Pinterest Predicts and Pinterest trends, the Lyst Index, TikTok and resale-platform trend reports, retailer best-seller pages.
4. Trade press and research summaries that publish figures: Business of Fashion, Vogue Business, WWD, McKinsey's State of Fashion, Circana.

Rules:
- Report only what a page you opened or were shown says. One signal, one page, with that page's exact URL.
- Quote a figure only when the page states it. Never estimate, average or invent a number, a date or a source.
- Prefer the last twelve months. Say when the page was published. Leave out anything older than two years.
- A signal is about a product, a style, a material, a colour or a search: something a line plan can act on. Leave out company news and stock prices.
- Cover what is rising and what is falling. Eight to fourteen signals is right; fewer when the evidence is thin, and say so in the notes.
- Brand names are for finding the evidence only. Write each signal about the kind of product, not a brand's own product.`;
  const text = `Categories this brand sells or plans: ${cats.join(', ') || '(not given: look at menswear-led, unisex basics)'}\n${asked.length ? `Its customers searched its store for these and found nothing, or it asked about them: ${asked.join(', ')}\n` : ''}\nFind the public demand signals and return them.`;
  const tools = [{ type: 'web_search_20260209', name: 'web_search', max_uses: 10 }, { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 8 }];
  const first = [{ role: 'user', content: [{ type: 'text', text }] }], base = { model: AI_MODEL, max_tokens: 8000, system, tools };
  // One request. With someone waiting (onStep) it is streamed, and each search and page is told as it starts. A stream that cannot be
  // started at all (nothing came back, and it was not the API saying no) falls back to the request in one piece, so the read still happens.
  const told = stepTeller(onStep);
  const ask = async (api, params) => {
    if (onStep && typeof api.stream === 'function') {
      let got = false;
      try {
        const stream = api.stream(params);
        stream.on('contentBlock', b => { got = true; told.block(b); });
        stream.on('text', d => { got = true; told.text(d); });
        return await stream.finalMessage();
      } catch (e) { if (got || e instanceof Anthropic.APIError) throw e; }
    }
    return api.create(params);
  };
  // server tools can pause a long turn: hand the partial turn back until the model finishes (as src/ai.js does for its own research)
  const run = async structured => {
    const params = structured ? { ...base, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort: 'medium', format: { type: 'json_schema', schema: MARKET_SCHEMA } } }
      : { ...base, system: base.system + '\n\nFinish with a single JSON object matching this JSON schema and nothing after it:\n' + JSON.stringify(MARKET_SCHEMA) };
    let messages = first, res;
    for (let i = 0; i < 5; i++) { res = await ask(structured ? client.beta.messages : client.messages, { ...params, messages }); if (res.stop_reason !== 'pause_turn') break; messages = [...messages, { role: 'assistant', content: res.content }]; }
    return res;
  };
  let response; try { response = await run(true); } catch (e) { if (!(e instanceof Anthropic.BadRequestError)) throw e; response = await run(false); }
  if (response.stop_reason === 'refusal') return { summary: '', signals: [], consulted: [], notes: 'The assistant declined to make this read.', model: response.model || AI_MODEL };
  if (response.stop_reason === 'max_tokens') throw new Error('The market read was cut off before it finished');
  const consulted = new Set();
  for (const b of response.content) {
    if ((b.type === 'web_search_tool_result' || b.type === 'web_fetch_tool_result') && Array.isArray(b.content)) for (const r of b.content) if (r.url) consulted.add(r.url);
    if (b.type === 'web_fetch_tool_result' && b.content?.url) consulted.add(b.content.url);
    if (b.type === 'server_tool_use' && b.name === 'web_fetch' && b.input?.url) consulted.add(b.input.url);
    if (b.type === 'text' && Array.isArray(b.citations)) for (const c of b.citations) if (c.url) consulted.add(c.url);
  }
  const out = response.content.filter(b => b.type === 'text').map(b => b.text).join('').trim(); let obj = {};
  try { obj = JSON.parse(out.slice(Math.max(0, out.indexOf('{')), out.lastIndexOf('}') + 1)); } catch { const s = out.lastIndexOf('{"summary"'); if (s >= 0) obj = JSON.parse(out.slice(s, out.lastIndexOf('}') + 1)); }
  return { summary: clip(obj.summary, 600), signals: Array.isArray(obj.signals) ? obj.signals : [], notes: clip(obj.notes, 600), consulted: [...consulted].slice(0, 60), model: response.model || AI_MODEL, usage: response.usage || null };
}
// What we are willing to keep of a read: a line needs a term, a direction we know, and a source the assistant really had in front of it.
// → { signals, dropped }
export function cleanMarket(raw, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const hosts = new Set((raw?.consulted || []).map(hostOf).filter(Boolean)), out = []; let dropped = 0;
  for (const s of raw?.signals || []) {
    const term = clip(s?.term, 80), url = /^https?:\/\//i.test(String(s?.sourceUrl || '')) ? String(s.sourceUrl).slice(0, 400) : '', what = clip(s?.what, 320), published = /^\d{4}-\d{2}(-\d{2})?$/.test(String(s?.published || '')) ? String(s.published) : '';
    if (!term || !what || !DIRECTIONS.includes(s?.direction) || !url || !hosts.has(hostOf(url)) || (published && published.slice(0, 4) < String(Number(today.slice(0, 4)) - 2))) { dropped++; continue; }
    out.push({ term, category: categoryOf(`${term} ${s.category || ''}`), direction: s.direction, changePct: null, what, sourceName: clip(s.sourceName, 60) || hostOf(url), sourceUrl: url, published, kind: ['search', 'retail', 'report', 'social', 'press'].includes(s.kind) ? s.kind : 'press', peak: '' });
  }
  return { signals: out.slice(0, 16), dropped };
}

// ---- what the market says ------------------------------------------------------------------------------------------------------------------------
// signals: [{ term, category, direction, changePct, what, sourceName, sourceUrl, published, kind, peak, readAt }]
export function marketRead(signals) {
  const live = (signals || []).filter(s => s && s.term && DIRECTIONS.includes(s.direction)); if (!live.length) return null;
  const shape = s => ({ term: s.term, category: s.category || 'other', categoryLabel: categoryLabel(s.category || 'other'), direction: s.direction, changePct: s.changePct == null ? null : Number(s.changePct), what: s.what, sourceName: s.sourceName, sourceUrl: s.sourceUrl, published: s.published || '', kind: s.kind, peak: s.peak || '' });
  // the strongest move first, then the newest page
  const order = (a, b) => Math.abs(b.changePct ?? 0) - Math.abs(a.changePct ?? 0) || String(b.published).localeCompare(String(a.published));
  const of = d => live.filter(s => s.direction === d).map(shape).sort(order);
  return { total: live.length, rising: of('rising'), falling: of('falling'), steady: of('steady'), sources: [...new Set(live.map(s => s.sourceName).filter(Boolean))] };
}
export function marketDigest(read) {
  if (!read?.total) return null; const line = s => ({ what: s.term, says: s.what, source: s.sourceName, ...(s.published ? { published: s.published } : {}) });
  return { ...(read.rising.length ? { rising: read.rising.slice(0, 8).map(line) } : {}), ...(read.falling.length ? { falling: read.falling.slice(0, 5).map(line) } : {}) };
}
