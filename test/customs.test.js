import { test } from 'node:test';
import assert from 'node:assert/strict';
import { landedOf, cleanCustoms, cleanRates, countryCode, DEFAULT_RATES } from '../src/customs.js';

test('landed cost per unit: duty on the factory cost, freight by packed weight, customs fees', () => {
  // the Ouster tee: $18.40 factory cost, 16.5% duty + 7.5% Section 301 + 12.5% extra on goods from China, 300 g packed
  const tee = cleanCustoms({ hsCode: '6109.10', originCountry: 'China', mfnPct: 16.5, section301Pct: 7.5, packedWeightG: 300 }).value;
  const l = landedOf(1840, tee, DEFAULT_RATES);
  assert.equal(l.ratePct, 36.5);
  assert.equal(l.dutyCents, 672); assert.equal(l.freightCents, 90); assert.equal(l.feesCents, 29);
  assert.equal(l.cents, 791, 'the same $7.91 worked out by hand for the store');
  // not made in China: the duty rate alone, no Section 301 or China extra
  const de = cleanCustoms({ hsCode: '9608.10', originCountry: 'DE', mfnPct: 5.5, section301Pct: 25, packedWeightG: 60 }).value;
  assert.equal(landedOf(8200, de, DEFAULT_RATES).ratePct, 5.5);
  assert.equal(landedOf(8200, null, DEFAULT_RATES), null, 'no customs data, nothing worked out');
  // made in the US: nothing is imported, only the freight (a duty rate left on it is ignored)
  const us = cleanCustoms({ hsCode: '3924.10', originCountry: 'US', mfnPct: 3.4, packedWeightG: 200 }).value;
  assert.deepEqual(landedOf(1200, us, DEFAULT_RATES), { cents: 60, ratePct: 0, dutyCents: 0, freightCents: 60, feesCents: 0 });
  // the rates are the shop's to change
  assert.equal(landedOf(1000, tee, { ...DEFAULT_RATES, freightPerKgCents: 1000, chinaExtraPct: 0 }).cents, Math.round(1000 * 0.24 + 300 + 1000 * 0.005 + 20));
});

test('customs details are checked in words, and cleaned to one shape', () => {
  const ok = cleanCustoms({ hsCode: '610910', htsCode: '6109100012', description: '  T-shirts,  knitted ', originCountry: 'china', mfnPct: '16.5', section301Pct: '7.5', packedWeightG: '300.4', confidence: 'high', reason: 'cotton jersey' }, { source: 'ai' }).value;
  assert.equal(ok.hsCode, '6109.10'); assert.equal(ok.htsCode, '6109.10.0012'); assert.equal(ok.originCountry, 'CN'); assert.equal(ok.packedWeightG, 300);
  assert.equal(ok.description, 'T-shirts, knitted'); assert.equal(ok.source, 'ai'); assert.equal(ok.confidence, 'high');
  assert.match(cleanCustoms({ hsCode: '61', mfnPct: 1, packedWeightG: 1 }).error, /six digits/);
  assert.match(cleanCustoms({ hsCode: '6109.10', originCountry: 'Atlantis', mfnPct: 1, packedWeightG: 1 }).error, /Made in/);
  assert.match(cleanCustoms({ hsCode: '6109.10', mfnPct: 'lots', packedWeightG: 1 }).error, /Duty rate/);
  assert.match(cleanCustoms({ hsCode: '6109.10', mfnPct: 5, packedWeightG: 0 }).error, /Packed weight/);
  assert.equal(cleanCustoms({ hsCode: '6109.10', mfnPct: 5, packedWeightG: 10, confidence: 'certain' }).value.confidence, null);
  assert.equal(countryCode('Viet Nam'), 'VN'); assert.equal(countryCode('us'), 'US'); assert.equal(countryCode(''), '');
});

test('the shared rates are checked', () => {
  assert.deepEqual(cleanRates(DEFAULT_RATES).value, DEFAULT_RATES);
  assert.match(cleanRates({ ...DEFAULT_RATES, freightPerKgCents: -1 }).error, /Freight/);
  assert.match(cleanRates({ ...DEFAULT_RATES, chinaExtraPct: 'x' }).error, /China/);
});
