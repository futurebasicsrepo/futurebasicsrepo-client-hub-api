import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTrendsCsv, trendSignal, cleanMarket, marketRead, marketDigest, readMarket } from '../src/lab-market.js';
import { generateLines, marketBrief, trendRead, planFixture } from '../src/lab-plan.js';

// a weekly Google Trends export: two years, so the comparison is with the same weeks a year earlier
const weekly = (terms, n = 110) => { let s = 'Category: All categories\n\nWeek,' + terms.map(t => `${t.name}: (United States)`).join(',') + '\n'; const d0 = Date.UTC(2024, 10, 17);
  for (let i = 0; i < n; i++) s += new Date(d0 + i * 7 * 86400000).toISOString().slice(0, 10) + ',' + terms.map(t => t.at(i, n)).join(',') + '\n'; return s; };

test('a Google Trends export says which searches are rising, against the same weeks a year earlier', () => {
  const r = parseTrendsCsv(weekly([{ name: 'rain jacket', at: (i, n) => (i >= n - 4 ? 60 : i >= n - 56 && i < n - 52 ? 40 : 30) }, { name: 'skinny jeans', at: (i, n) => (i >= n - 4 ? 20 : i >= n - 56 && i < n - 52 ? 40 : 30) }, { name: 'crew socks', at: () => 50 }, { name: 'rare thing', at: (i, n) => (i >= n - 4 ? '<1' : 0) }]));
  assert.ok(r.ok); assert.equal(r.kind, 'interest');
  assert.deepEqual(r.rows.map(x => [x.term, x.direction, x.changePct, x.region]), [['rain jacket', 'rising', 50, 'United States'], ['skinny jeans', 'falling', -50, 'United States'], ['crew socks', 'steady', 0, 'United States'], ['rare thing', 'rising', 100, 'United States']]);
  assert.equal(r.rows[0].basis, 'against the same weeks a year earlier'); assert.ok(r.rows[0].peak, 'two years of weeks say which month is strongest');
  const short = parseTrendsCsv(weekly([{ name: 'cargo shorts', at: (i, n) => (i >= n - 4 ? 45 : 30) }], 30)); assert.ok(short.ok); assert.equal(short.rows[0].basis, 'against the months before'); assert.equal(short.rows[0].changePct, 50); assert.equal(short.rows[0].peak, null);
  assert.match(parseTrendsCsv(weekly([{ name: 'x', at: () => 1 }], 5)).error, /too short/); assert.match(parseTrendsCsv('Product,Qty\nTee,4\n').error, /Google Trends export/); assert.equal(parseTrendsCsv('').ok, false);
  const s = trendSignal(r.rows[0]); assert.equal(s.sourceName, 'Google Trends (your export)'); assert.match(s.what, /^Up 50% against the same weeks a year earlier in United States; strongest in /); assert.equal(s.category, 'outerwear'); assert.match(s.sourceUrl, /^https:\/\/trends\.google\.com\/trends\/explore\?q=rain%20jacket$/);
});

test('a related-queries export gives the rising searches, breakouts included', () => {
  const r = parseTrendsCsv('Category: All categories\n\nTOP\nrain jacket women,100\nrain jacket men,80\n\nRISING\ngorpcore jacket,Breakout\nwaxed rain jacket,+250%\n');
  assert.ok(r.ok); assert.equal(r.kind, 'related'); assert.deepEqual(r.rows.map(x => [x.term, x.direction, x.changePct]), [['gorpcore jacket', 'rising', null], ['waxed rain jacket', 'rising', 250]]);
  assert.match(trendSignal(r.rows[0]).what, /^Breakout a breakout search on Google Trends\.$/);
});

test('a market read keeps only lines whose source the assistant really had in front of it', () => {
  const raw = { consulted: ['https://www.shopify.com/blog/trending-products', 'https://trends.google.com/trends/explore?q=x'], signals: [
    { term: 'Wide-leg trousers', category: 'Bottoms', direction: 'rising', what: 'Listed among trending products.', sourceName: 'Shopify', sourceUrl: 'https://shopify.com/blog/trending-products', published: '2026-11', kind: 'retail' },
    { term: 'Made up', direction: 'rising', what: 'No such page was opened.', sourceName: 'Nowhere', sourceUrl: 'https://invented.example.org/a', published: '2026-11', kind: 'press' },
    { term: 'Old news', direction: 'falling', what: 'From years ago.', sourceName: 'Shopify', sourceUrl: 'https://www.shopify.com/blog/old', published: '2021-03', kind: 'report' },
    { term: 'No link', direction: 'rising', what: 'x', sourceName: 'Someone', sourceUrl: 'not a url', published: '', kind: 'press' }, { term: 'Sideways', direction: 'booming', what: 'x', sourceName: 'Shopify', sourceUrl: 'https://www.shopify.com/blog/x', published: '', kind: 'press' },
    { term: 'Rain jacket', direction: 'steady', what: 'Flat on last year.', sourceName: '', sourceUrl: 'https://trends.google.com/trends/explore?q=rain%20jacket', published: 'last week', kind: 'weird' }] };
  const { signals, dropped } = cleanMarket(raw, { today: '2026-12-23' });
  assert.deepEqual(signals.map(s => s.term), ['Wide-leg trousers', 'Rain jacket']); assert.equal(dropped, 4);
  assert.equal(signals[0].category, 'bottoms'); assert.equal(signals[1].sourceName, 'trends.google.com', 'a source with no name is named by its site'); assert.equal(signals[1].published, ''); assert.equal(signals[1].kind, 'press');
  assert.deepEqual(cleanMarket({ signals: raw.signals, consulted: [] }).signals, [], 'with nothing consulted, nothing is kept'); assert.deepEqual(cleanMarket(null), { signals: [], dropped: 0 });
});

test('the market reads as rising, falling and steady, and the plan draft is told it with its sources', async () => {
  const sig = [{ term: 'rain jacket', category: 'outerwear', direction: 'rising', changePct: 50, what: 'Up 50%.', sourceName: 'Google Trends (your export)', sourceUrl: 'https://trends.google.com/x', published: '2026-12-14', kind: 'search' },
    { term: 'Wide-leg trousers', category: 'bottoms', direction: 'rising', changePct: null, what: 'Listed among trending products.', sourceName: 'Shopify', sourceUrl: 'https://www.shopify.com/blog/t', published: '2026-11', kind: 'retail' },
    { term: 'skinny jeans', category: 'bottoms', direction: 'falling', changePct: -50, what: 'Down 50%.', sourceName: 'Google Trends (your export)', sourceUrl: 'https://trends.google.com/y', published: '2026-12-14', kind: 'search' }, { term: 'bad', direction: 'sideways' }];
  const r = marketRead(sig); assert.equal(r.total, 3); assert.deepEqual(r.rising.map(s => s.term), ['rain jacket', 'Wide-leg trousers'], 'the strongest move first'); assert.deepEqual(r.falling.map(s => s.term), ['skinny jeans']); assert.deepEqual(r.sources, ['Google Trends (your export)', 'Shopify']); assert.equal(marketRead([]), null);
  const d = marketDigest(r); assert.deepEqual(d.rising[1], { what: 'Wide-leg trousers', says: 'Listed among trending products.', source: 'Shopify', published: '2026-11' }); assert.equal(d.falling.length, 1); assert.equal(marketDigest(null), null);
  const trends = trendRead([{ id: 'a', title: 't', category: 'tops', price: 50, heat: 50, firstSeenAt: '2026-10-01T00:00:00Z', attrs: {}, brand: 'R', role: 'reference' }], { now: new Date('2026-10-17') }); let seen;
  const ask = async a => { seen = a; return { json: planFixture({ user: a.user }), usage: {} }; }, env = { ANTHROPIC_API_KEY: 'k', AI_FIXTURE: 'x' };
  await generateLines({ trends, size: 3, market: d, env, askImpl: ask });
  assert.match(seen.user, /<market>.*rain jacket.*Shopify.*<\/market>/s); assert.match(seen.user, /the brand's own data wins/); assert.match(seen.user, /name the source in its rationale/);
  await generateLines({ trends, size: 3, env, askImpl: ask }); assert.ok(!/<market>/.test(seen.user)); assert.equal(marketBrief(null), ''); assert.equal(marketBrief({}), '');
});

test('without a key the read is a marked fixture, and its unsourced line does not survive cleaning', async () => {
  const was = process.env.AI_FIXTURE; process.env.AI_FIXTURE = '/nonexistent-fixture.json';
  try { const raw = await readMarket({ categories: ['Outerwear'], terms: ['rain jacket'], today: '2026-12-23' }); assert.equal(raw.model, 'fixture'); assert.equal(raw.signals.length, 3);
    const { signals, dropped } = cleanMarket(raw, { today: '2026-12-23' }); assert.deepEqual(signals.map(s => [s.term, s.direction]), [['rain jacket', 'rising'], ['skinny jeans', 'falling']]); assert.equal(dropped, 1); }
  finally { if (was === undefined) delete process.env.AI_FIXTURE; else process.env.AI_FIXTURE = was; }
});

test('what the assistant is doing, in words for the person waiting: a search, a page, and then the write-up', async () => {
  const { stepOf, stepTeller } = await import('../src/lab-market.js');
  assert.deepEqual(stepOf({ type: 'server_tool_use', name: 'web_search', input: { query: '  wide-leg   denim trend 2026 ' } }), { kind: 'search', label: 'Searching: wide-leg denim trend 2026' });
  assert.deepEqual(stepOf({ type: 'server_tool_use', name: 'web_fetch', input: { url: 'https://www.shopify.com/blog/trending-products?x=1' } }), { kind: 'page', label: 'Reading shopify.com' }); // the site, never the whole address
  assert.equal(stepOf({ type: 'server_tool_use', name: 'web_fetch', input: { url: 'not a url' } }).label, 'Reading a page it found');
  assert.equal(stepOf({ type: 'server_tool_use', name: 'web_search', input: {} }).label, 'Searching public sources');
  assert.equal(stepOf({ type: 'server_tool_use', name: 'code_execution', input: {} }).kind, 'sort');
  for (const b of [{ type: 'text', text: 'x' }, { type: 'web_search_tool_result', content: [] }, { type: 'server_tool_use', name: 'bash_code_execution' }, null, undefined]) assert.equal(stepOf(b), null);
  assert.ok(stepOf({ type: 'server_tool_use', name: 'web_search', input: { query: 'q'.repeat(400) } }).label.length <= 101);

  const said = [], t = stepTeller(s => said.push(s));
  t.text('I will look for search trends first. '.repeat(20)); // words before any search are not the write-up
  t.block({ type: 'server_tool_use', name: 'web_search', input: { query: 'rain jacket trend' } });
  t.block({ type: 'web_search_tool_result', content: [] });
  t.block({ type: 'server_tool_use', name: 'web_fetch', input: { url: 'https://trends.google.com/trending' } });
  t.text('x'.repeat(300)); assert.equal(said.length, 2); // not yet enough to call it writing
  t.text('x'.repeat(200)); t.text('x'.repeat(900));
  assert.deepEqual(said, [{ label: 'Searching: rain jacket trend', searches: 1, pages: 0 }, { label: 'Reading trends.google.com', searches: 1, pages: 1 }, { label: 'Writing up what it found', searches: 1, pages: 1 }]);
  t.block({ type: 'server_tool_use', name: 'web_search', input: { query: 'second look' } }); t.text('y'.repeat(500));
  assert.equal(said.at(-2).label, 'Searching: second look'); assert.equal(said.at(-1).label, 'Writing up what it found'); assert.deepEqual(t.counts(), { searches: 2, pages: 1 });
  // a listener that throws never breaks the read, and no listener is fine
  const loud = stepTeller(() => { throw new Error('the page went away'); }); loud.block({ type: 'server_tool_use', name: 'web_search', input: { query: 'x' } });
  stepTeller(null).block({ type: 'server_tool_use', name: 'web_search', input: { query: 'x' } });
});

test('the stand-in read tells its steps too, so the page can be checked without the assistant', async () => {
  const was = process.env.AI_FIXTURE; process.env.AI_FIXTURE = '/no/such/file.json';
  try { const said = []; await readMarket({ categories: ['Outerwear'], terms: ['rain jacket'], today: '2026-12-23', onStep: s => said.push(s) });
    assert.deepEqual(said, [{ label: 'Searching: rain jacket search trend', searches: 1, pages: 0 }, { label: 'Reading example.com', searches: 1, pages: 1 }]); }
  finally { if (was === undefined) delete process.env.AI_FIXTURE; else process.env.AI_FIXTURE = was; }
});

test('with someone waiting the read is streamed, and a stream that cannot start falls back to one request', async () => {
  const { readFileSync } = await import('node:fs'); const src = readFileSync(new URL('../src/lab-market.js', import.meta.url), 'utf8');
  assert.match(src, /if \(onStep && typeof api\.stream === 'function'\)/);
  assert.match(src, /stream\.on\('contentBlock', b => \{ got = true; told\.block\(b\); \}\)/);
  assert.match(src, /return await stream\.finalMessage\(\);\s*\} catch \(e\) \{ if \(got \|\| e instanceof Anthropic\.APIError\) throw e; \}\s*\}\s*return api\.create\(params\);/);
  // the SDK this was written against has both: a stream on the beta and the plain client, with these events
  const d = f => readFileSync(new URL(`../node_modules/@anthropic-ai/sdk/lib/${f}`, import.meta.url), 'utf8');
  for (const f of ['BetaMessageStream.d.ts', 'MessageStream.d.ts']) { assert.match(d(f), /contentBlock: \(content: /); assert.match(d(f), /text: \(textDelta: string, textSnapshot: string\) => void/); assert.match(d(f), /finalMessage\(\): Promise</); }
});
