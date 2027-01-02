/* City Circuit: paying without leaving the game (docs/race.md, "Paying in the game").
 *
 * Shopify's own wallet buttons (Shop Pay, Apple Pay, Google Pay: whichever the shop takes and the device has), from Shopify's Checkout Kit
 * for the web. They are shown in the store's panel for the size that is picked. A tap opens the wallet over the game; the shop takes the
 * money and makes the order, and nothing about the card is ever in the game. They need the shop's public Storefront API token, and only
 * sell what is published to that token's sales channel. Without a token, or on a device with no wallet, there are no buttons and the
 * store works as it did: the bag and the shop's checkout.
 *
 *   FBPay.create({ domain, token, country, language }) → null without a usable domain and token, or
 *     { show(into, { variant, code, say, allow }), hide(into), state }     state: 'loading' | 'ready' | 'unavailable'
 *   FBPay.cartBody({ variant, country, code }) → what the shop is asked for when a wallet is picked (no browser: a test reads it)
 */
(function () {
  'use strict';
  const KIT = 'https://cdn.shopify.com/checkout-kit/v4/checkout-kit.js', TAG = 'shopify-accelerated-checkout-buttons', API = '2026-07';
  const CART = 'mutation GameCart($input: CartInput!) { cartCreate(input: $input) { cart { id checkoutUrl } userErrors { field message } } }';
  const gid = v => (/^gid:/.test(String(v)) ? String(v) : `gid://shopify/ProductVariant/${String(v).replace(/\D/g, '')}`);
  // One of that size, for a buyer in that country (so the cart is in the money the wallet shows), marked as from the game, with the
  // player's code if they have won one
  function cartBody({ variant, country, code }) {
    return { query: CART, variables: { input: { lines: [{ merchandiseId: gid(variant), quantity: 1 }], ...(/^[A-Z]{2}$/.test(country || '') ? { buyerIdentity: { countryCode: country } } : {}),
      attributes: [{ key: 'From', value: 'City Circuit' }], ...(code && /^[\w-]{3,40}$/.test(code) ? { discountCodes: [code] } : {}) } } };
  }
  const usable = o => Boolean(o && typeof o.token === 'string' && /^[\w-]{8,80}$/.test(o.token) && /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(o.domain || ''));

  function create(o = {}) {
    if (!usable(o) || typeof document === 'undefined' || typeof customElements === 'undefined') return null;
    const country = /^[A-Z]{2}$/.test(o.country || '') ? o.country : 'US', language = o.language || 'en'; let el = null, loading = null, now = null, state = 'loading';
    const newCart = async (variant, where, signal) => {
      const r = await fetch(`https://${o.domain}/api/${API}/graphql.json`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'X-Shopify-Storefront-Access-Token': o.token }, body: JSON.stringify(cartBody({ variant, country: where || country, code: now && now.code })) });
      const c = r.ok ? ((await r.json()).data || {}).cartCreate : null; if (!c || !c.cart || (c.userErrors || []).length) throw new Error('No cart was made'); return c.cart; };
    // Shopify's script is fetched the first time the buttons are wanted, not as the game loads
    const load = () => (loading ||= import(KIT).then(m => m.loadComponents([TAG])).then(() => customElements.whenDefined(TAG)));
    const mark = into => { if (into) into.classList.toggle('on', state === 'ready' && Boolean(now)); };
    function make() {
      el = document.createElement(TAG); for (const [k, v] of [['store-domain', o.domain], ['country', country], ['language', language], ['wallet-count', '2'], ['hide-more-payment-options', '']]) el.setAttribute(k, v); el.storefrontAccessToken = o.token;
      // a wallet was picked: the cart is made now, for this size only. allow() has the last word (false stops it without a message)
      el.onCartRequest = async ({ country: where, variantId, signal }) => { const w = now; if (!w || (w.allow && (await w.allow()) === false)) { const e = new Error('Stopped'); e.name = 'AbortError'; throw e; } return { cartId: (await newCart(variantId || w.variant, where, signal)).id }; };
      el.addEventListener('render', e => { const a = e.detail && e.detail.availability; state = a && a.state === 'ready' ? 'ready' : 'unavailable'; mark(el.parentNode); });
      el.addEventListener('error', e => { const x = (e.detail && e.detail.error) || {}; if (now && now.say) now.say(x.message ? String(x.message).slice(0, 140) : x.code === 'merchandise_unavailable' ? 'That has just gone.' : 'The wallet could not open. The shop’s checkout still can.'); });
    }
    // the buttons for that size, in that place
    function show(into, what) {
      now = what; if (!into) return; mark(into);
      load().then(() => { if (now !== what) return; if (!el) make(); if (el.parentNode !== into) into.append(el); const v = gid(what.variant); if (el.variantId !== v) { if (el.configure) el.configure({ variantId: v }); else el.variantId = v; } mark(into); }, () => { state = 'unavailable'; mark(into); });
    }
    const hide = into => { now = null; mark(into); };
    return { show, hide, get state() { return state; } };
  }

  window.FBPay = { create, cartBody, usable, KIT, TAG };
})();
