import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEvent, calendarRead, calendarDigest, dayOf, EVENT_KIND_IDS, parseDemandCsv, demandRead, demandDigest, DEMAND_KIND_IDS } from '../src/lab-signals.js';
import { salesRead, salesDigest, matchCost, costFor, parseSalesCsv } from '../src/lab-sales.js';
import { generateLines, calendarBrief, demandBrief, trendRead, planFixture } from '../src/lab-plan.js';

test('a calendar entry is cleaned: a name, real dates in order, a kind we know', () => {
  assert.deepEqual(cleanEvent({ name: '  Hayes Valley   pop-up ', kind: 'popup', city: 'San Francisco', startsOn: '2027-01-14', endsOn: '2027-01-16', expected: '2400' }), { name: 'Hayes Valley pop-up', kind: 'popup', city: 'San Francisco', startsOn: '2027-01-14', endsOn: '2027-01-16', expected: 2400, note: '' });
  assert.equal(cleanEvent({ name: 'Drop', startsOn: '2027-05-11' }).endsOn, '2027-05-11', 'one day when no end is given'); assert.equal(cleanEvent({ name: 'Drop', kind: 'party', startsOn: '2027-05-11' }).kind, 'other'); assert.equal(cleanEvent({ name: 'Drop', startsOn: '2027-05-11', expected: '' }).expected, null);
  assert.match(cleanEvent({ startsOn: '2027-05-11' }).error, /name/); assert.match(cleanEvent({ name: 'x' }).error, /start date/); assert.match(cleanEvent({ name: 'x', startsOn: '2027-02-30' }).error, /start date/);
  assert.match(cleanEvent({ name: 'x', startsOn: '2027-05-11', endsOn: '2027-05-01' }).error, /before it starts/); assert.match(cleanEvent({ name: 'x', startsOn: '2027-05-11', endsOn: '2029-05-11' }).error, /longer than a year/); assert.match(cleanEvent({ name: 'x', startsOn: '2027-05-11', expected: -4 }).error, /visitors/);
  assert.equal(dayOf('2027-13-01'), null); assert.equal(dayOf('2027-02-28T10:00:00Z'), '2027-02-28'); for (const k of ['popup', 'event', 'drop', 'wholesale']) assert.ok(EVENT_KIND_IDS.includes(k));
});

test('the calendar says what is coming, soonest first, and lays the next twelve months out', () => {
  const ev = [{ id: 'c', name: 'Paris showroom', kind: 'wholesale', city: 'Paris', startsOn: '2027-06-20', endsOn: '2027-06-26' }, { id: 'a', name: 'Pop-up', kind: 'popup', city: 'San Francisco', startsOn: '2027-01-14', endsOn: '2027-01-16', expected: 2400 },
    { id: 'old', name: 'Last fair', kind: 'event', startsOn: '2026-10-01', endsOn: '2026-10-02' }, { id: 'now', name: 'Window', kind: 'retail', city: 'San Francisco', startsOn: '2026-12-01', endsOn: '2027-02-10' }, { id: 'bad', name: 'No date', startsOn: 'soon' }];
  const r = calendarRead(ev, { today: '2026-12-22' });
  assert.deepEqual(r.upcoming.map(e => e.id), ['now', 'a', 'c']); assert.deepEqual(r.past.map(e => e.id), ['old']); assert.equal(r.upcoming[0].on, true); assert.equal(r.upcoming[0].daysAway, 0);
  assert.equal(r.upcoming[1].daysAway, 23); assert.equal(r.upcoming[1].days, 3); assert.equal(r.upcoming[1].kindLabel, 'Pop-up'); assert.deepEqual(r.cities, ['San Francisco', 'Paris']); assert.equal(r.expected, 2400);
  assert.equal(r.months.length, 12); assert.equal(r.months[0].period, '2026-12'); assert.equal(r.months[11].period, '2027-11'); assert.deepEqual(r.months[1].events, ['now', 'a'], 'January holds the window that runs through it and the pop-up'); assert.deepEqual(r.months[6].events, ['c']);
  const d = calendarDigest(r); assert.equal(d.length, 3); assert.deepEqual(d[1], { name: 'Pop-up', what: 'Pop-up', city: 'San Francisco', from: '2027-01-14', to: '2027-01-16', expectedVisitors: 2400 }); assert.equal(calendarDigest(calendarRead([], { today: '2026-12-22' })), null);
});

test('a waitlist export is counted a product, and no email is read from it', () => {
  let wl = 'Email,Product Name,Variant\n'; for (const [n, k] of [['Cytoshift XTrainer', 5], ['Collegiate T Shirt', 2]]) for (let i = 0; i < k; i++) wl += `p${i}@buyer.test,"${n}",M\n`;
  const r = parseDemandCsv(wl, { name: 'back-in-stock-signups.csv' }); assert.ok(r.ok); assert.equal(r.kind, 'restock', 'the file name says what it is'); assert.equal(r.columns.count, 'one a row');
  assert.deepEqual(r.rows.map(x => [x.label, x.count, x.category]), [['Cytoshift XTrainer', 5, 'footwear'], ['Collegiate T Shirt', 2, 'tops']]); assert.ok(!/buyer\.test/.test(JSON.stringify(r)));
  assert.equal(parseDemandCsv('Product,Signups\nFlyer Jacket,22\nTOTAL,22\n', { kind: 'preorder' }).kind, 'preorder'); assert.equal(parseDemandCsv('Product,Signups\nFlyer Jacket,22\nTOTAL,22\n').rows.length, 1); assert.equal(parseDemandCsv('Product,Signups\nFlyer Jacket,22\n').kind, 'waitlist');
  const s = parseDemandCsv('Search query,Total searches,Searches with no results\nShorts,90,64\nrain jacket,40,38\nshorts,3,2\nhoodie,50,0\n'); assert.ok(s.ok); assert.equal(s.kind, 'search'); assert.equal(s.columns.count, 'Searches with no results');
  assert.deepEqual(s.rows.map(x => [x.label, x.count]), [['shorts', 66], ['rain jacket', 38]], 'a search is counted by how often it found nothing; one that always found something is not demand');
  assert.match(parseDemandCsv('a,b\n1,2').error, /No product or search column/); assert.match(parseDemandCsv('Product\n').error, /no rows/); for (const k of ['waitlist', 'preorder', 'restock', 'search']) assert.ok(DEMAND_KIND_IDS.includes(k));
});

test('demand reads as what is most wanted and what was searched for and not found', () => {
  const r = demandRead([{ kind: 'restock', label: 'Cytoshift XTrainer', category: 'footwear', count: 86 }, { kind: 'waitlist', label: 'cytoshift xtrainer', category: 'footwear', count: 14 }, { kind: 'request', label: 'Flyer Jacket in olive', category: 'outerwear', count: 30 },
    { kind: 'search', label: 'shorts', category: 'bottoms', count: 64 }, { kind: 'search', label: 'rain jacket', category: 'outerwear', count: 38 }, { kind: 'search', label: 'nothing', count: 0 }]);
  assert.equal(r.total, 232); assert.deepEqual(r.wanted.map(x => [x.label, x.count, x.kinds]), [['Cytoshift XTrainer', 100, ['restock', 'waitlist']], ['Flyer Jacket in olive', 30, ['request']]]); assert.deepEqual(r.searches.map(x => [x.label, x.count]), [['shorts', 64], ['rain jacket', 38]]);
  assert.deepEqual(r.kinds.map(k => [k.id, k.count]), [['waitlist', 14], ['restock', 86], ['request', 30], ['search', 102]]); assert.deepEqual(r.categories.map(c => [c.id, c.count]), [['footwear', 100], ['outerwear', 68], ['bottoms', 64]]);
  const d = demandDigest(r); assert.deepEqual(d.mostWanted[0], { name: 'Cytoshift XTrainer', category: 'footwear', people: 100, how: ['Back-in-stock requests', 'Waitlist'] }); assert.deepEqual(d.searchedAndNotFound[0], { search: 'shorts', times: 64 }); assert.equal(demandDigest(demandRead([])), null);
});

test('what sold is matched to its hub product for what it cost: margin, profit, and what is thin', () => {
  const costs = [{ title: 'Boxy Tee - Heavyweight', tiers: [{ minQuantity: 50, costCents: 1400 }, { minQuantity: 300, costCents: 1200 }] }, { title: 'Cargo Pant', tiers: [{ minQuantity: 50, costCents: 9000 }] }, { title: 'Coach Jacket', tiers: [{ minQuantity: 50, costCents: 0 }] }];
  assert.equal(matchCost('Cargo Pant', costs).title, 'Cargo Pant'); assert.equal(matchCost('cargo pants', costs).title, 'Cargo Pant', 'a plural is the same product'); assert.equal(matchCost('Heavyweight Boxy Tee', costs).title, 'Boxy Tee - Heavyweight', 'the same words in another order');
  assert.equal(matchCost('Boxy Hoodie', costs), null, 'one word in common is not the same product'); assert.equal(matchCost('', costs), null);
  assert.equal(costFor(40, costs[0].tiers), 1400, 'under the smallest run: the smallest run\'s cost'); assert.equal(costFor(299, costs[0].tiers), 1400); assert.equal(costFor(300, costs[0].tiers), 1200); assert.equal(costFor(10, costs[2].tiers), null);
  const rows = parseSalesCsv('Product,Month,Net quantity,Net sales\nHeavyweight Boxy Tee,2026-03,400,19200\nCargo Pant,2026-03,20,2400\nCoach Jacket,2026-03,10,1500\nCap,2026-03,30,1050\n', { channel: 'd2c' }).rows;
  const read = salesRead(rows, { costs }), m = read.margin;
  assert.equal(m.products, 2, 'the jacket has no cost on the hub and the cap is not on it: neither is guessed'); assert.equal(m.revenueCents, 2160000); assert.equal(m.profitCents, 2160000 - 400 * 1200 - 20 * 9000); assert.equal(m.marginPct, 69.4); assert.equal(m.covered, 89.4);
  assert.deepEqual(m.mostProfit.map(p => [p.product, p.marginPct, p.costCents]), [['Heavyweight Boxy Tee', 75, 1200], ['Cargo Pant', 25, 9000]]); assert.deepEqual(m.thin.map(p => p.product), ['Cargo Pant']);
  assert.deepEqual(m.categories.map(c => [c.id, c.unitCostCents, c.marginPct]), [['tops', 1200, 75], ['bottoms', 9000, 25]]); assert.equal(read.top.find(p => p.product === 'Cap').marginPct, undefined);
  const d = salesDigest(read); assert.equal(d.marginPct, 69.4); assert.equal(d.thinMargin[0].name, 'Cargo Pant'); assert.equal(d.unitCostByCategory.tops, 12); assert.equal(d.bestSellers[0].marginPct, 75); assert.equal(salesRead(rows).margin, null); assert.equal(salesDigest(salesRead(rows)).marginPct, undefined);
});

test('the plan draft is told the calendar and the demand, each only when there is any', async () => {
  const trends = trendRead([{ id: 'a', title: 't', category: 'tops', price: 50, heat: 50, firstSeenAt: '2026-10-01T00:00:00Z', attrs: {}, brand: 'R', role: 'reference' }], { now: new Date('2026-10-17') }); let seen;
  const ask = async a => { seen = a; return { json: planFixture({ user: a.user }), usage: {} }; }, env = { ANTHROPIC_API_KEY: 'k', AI_FIXTURE: 'x' };
  const calendar = calendarDigest(calendarRead([{ id: 'a', name: 'Hayes Valley pop-up', kind: 'popup', city: 'San Francisco', startsOn: '2027-01-14', endsOn: '2027-01-16', expected: 2400 }], { today: '2026-12-22' }));
  const demand = demandDigest(demandRead([{ kind: 'restock', label: 'Cytoshift XTrainer', category: 'footwear', count: 86 }, { kind: 'search', label: 'shorts', category: 'bottoms', count: 64 }]));
  await generateLines({ trends, size: 3, calendar, demand, env, askImpl: ask });
  assert.match(seen.user, /<calendar>.*Hayes Valley pop-up.*<\/calendar>/s); assert.match(seen.user, /name the date in its rationale/); assert.match(seen.user, /<demand>.*Cytoshift XTrainer.*shorts.*<\/demand>/s); assert.match(seen.user, /a piece the line does not have yet/);
  await generateLines({ trends, size: 3, env, askImpl: ask }); assert.ok(!/<calendar>|<demand>/.test(seen.user));
  assert.equal(calendarBrief(null), ''); assert.equal(calendarBrief([]), ''); assert.equal(demandBrief(null), ''); assert.equal(demandBrief({}), '');
});
