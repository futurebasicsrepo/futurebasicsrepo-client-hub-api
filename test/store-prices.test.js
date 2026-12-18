import test from 'node:test';
import assert from 'node:assert/strict';
import { nameKey, tierFor, matchProducts, storePrice, variantsToSet } from '../src/store-prices.js';

test('product names match whatever the case, quotes and punctuation', () => {
  assert.equal(nameKey('T-Shirt “Infrared”'), nameKey('t-shirt "infrared"'));
  assert.equal(nameKey('Cap — Tan'), 'cap tan');
  assert.notEqual(nameKey('Cap — Tan'), nameKey('Cap — Green'));
});

test('the price comes from the tier asked for, else the first tier that has a wholesale price', () => {
  const tiers = [{ minQuantity: 250, wholesaleCents: 1800 }, { minQuantity: 50, wholesaleCents: null }, { minQuantity: 100, wholesaleCents: 2100 }];
  assert.equal(tierFor(tiers).minQuantity, 100);
  assert.equal(tierFor(tiers, 250).wholesaleCents, 1800);
  assert.equal(tierFor(tiers, 50).minQuantity, 100, 'a tier with no wholesale price is skipped');
  assert.equal(tierFor([{ minQuantity: 1, wholesaleCents: 0 }]), null);
  assert.equal(tierFor([]), null);
});

test('a confirmed link wins, then a title that matches exactly one store product, and no store product is used twice', () => {
  const hub = [{ id: 'a', title: 'T-Shirt “Infrared”' }, { id: 'b', title: 'Cap — Tan' }, { id: 'c', title: 'Notebook' }, { id: 'd', title: 'Mug' }];
  const store = [{ id: 's1', title: 'T-Shirt "Infrared"' }, { id: 's2', title: 'Cap - Tan' }, { id: 's3', title: 'Notebook' }, { id: 's4', title: 'Notebook' }, { id: 's5', title: 'Desk mug' }];
  const m = Object.fromEntries(matchProducts(hub, store, [{ productId: 'b', shopifyProductId: 's5' }]).map(x => [x.productId, x]));
  assert.deepEqual(m.a, { productId: 'a', shopifyProductId: 's1', by: 'title' });
  assert.deepEqual(m.b, { productId: 'b', shopifyProductId: 's5', by: 'link' }, 'the link staff chose is kept over the title');
  assert.equal(m.c.shopifyProductId, null, 'two store products with the same title: none is guessed');
  assert.equal(m.d.shopifyProductId, null);
  const gone = matchProducts([{ id: 'a', title: 'X' }], [{ id: 's1', title: 'X' }], [{ productId: 'a', shopifyProductId: 'deleted' }]);
  assert.deepEqual(gone[0], { productId: 'a', shopifyProductId: 's1', by: 'title' }, 'a link to a product no longer in the store falls back to the title');
});

test('the store price is one price or a range, and only variants not already at the price are changed', () => {
  assert.deepEqual(storePrice([{ price: '24.00' }, { price: '26.50' }]), { minCents: 2400, maxCents: 2650 });
  assert.equal(storePrice([]), null);
  assert.deepEqual(variantsToSet([{ id: 'v1', price: '24.00' }, { id: 'v2', price: '21.50' }], 2150), [{ id: 'v1', price: '21.50' }]);
});
