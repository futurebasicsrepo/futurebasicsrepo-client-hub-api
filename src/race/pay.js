/* City Circuit: paying without leaving the game (docs/race.md, "Paying in the game").
 *
 * Shopify's own wallet buttons (Shop Pay, Apple Pay, Google Pay: whichever the shop takes and the device has), from Shopify's Checkout Kit
 * for the web. They are shown in the store's panel for the size that is picked. A tap opens the wallet over the game; the shop takes the
 * money and makes the order, and nothing about the card is ever in the game. They need the shop's public Storefront API token, and only
 * sell what is published to that token's sales channel. Without a token, or on a device with no wallet, there are no buttons and the
 * store works as it did: the bag and the shop's checkout.
 *
 * On the shop's own page there is a second way, and it is tried first: the theme's own buy-now button, as Apple Pay. The City Circuit
 * section renders a product form with Shopify's payment button for each thing in the Games collection, off to one side; the game moves
 * the form for the thing that is picked into its panel and sets the size on it. Shopify's button offers one wallet of its own choosing
 * (Shop Pay on most visits, which leaves the page). Apple Pay is the one wallet that pays over the game (its sheet slides up and the
 * game stays behind it), so the game makes the button again to offer that: it is the same element with its `recommended` wallet set to
 * the shop's own Apple Pay settings, which is what Shopify itself sends to a shopper whose usual wallet is Apple Pay. Those settings
 * are read from the shop's cart buttons, which the section puts in a <template> (and, failing that, from a product page). The row is
 * up only while Shopify has really drawn an Apple Pay button in it, and every other wallet is hidden there. It needs no token and
 * sells anything on the Online Store. A drop is not on the Online Store, so it has no form.
 *
 *   FBPay.create({ domain, token, country, language }) → null without a usable domain and token, or
 *     { show(into, { variant, code, say, allow }), hide(into), state }     state: 'loading' | 'ready' | 'unavailable'
 *   FBPay.forms(selector) → null where the page has no such forms, or { show(into, { product, variant, page }) → whether it has one for that thing, hide(into) }
 *     (`page`: that thing's own page on the shop, where the shop's Apple Pay settings can be read if the section did not leave them)
 *     (the row gets its `on` only while an Apple Pay button is in that form)
 *   FBPay.either(first, second) → the first that has buttons for the thing, as one     (either may be null)
 *   FBPay.cartBody({ variant, country, code }) → what the shop is asked for when a wallet is picked (no browser: a test reads it)
 */
(function () {
  'use strict';
  const KIT = 'https://cdn.shopify.com/checkout-kit/v4/checkout-kit.js', TAG = 'shopify-accelerated-checkout-buttons', API = '2026-07', APPLE = 'shopify-apple-pay-button', BUY = 'shopify-accelerated-checkout'; // what Shopify's own script draws for Apple Pay, and its buy-now element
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
      now = what; if (!into) return false; mark(into);
      load().then(() => { if (now !== what) return; if (!el) make(); if (el.parentNode !== into) into.append(el); const v = gid(what.variant); if (el.variantId !== v) { if (el.configure) el.configure({ variantId: v }); else el.variantId = v; } mark(into); }, () => { state = 'unavailable'; mark(into); });
      return state !== 'unavailable';
    }
    const hide = into => { now = null; mark(into); if (el && el.parentNode) { mark(el.parentNode); el.remove(); } };
    return { show, hide, get state() { return state; } };
  }

  // The shop's own Apple Pay settings, out of what its cart buttons carry (a list of wallets, as JSON)
  const appleOf = text => { try { const all = JSON.parse(text); return (Array.isArray(all) && all.find(w => w && w.name === 'apple_pay' && w.wallet_params)) || null; } catch { return null; } };
  const plain = text => { const t = document.createElement('textarea'); t.innerHTML = text; return t.value; }; // &quot; and the rest, undone
  // The theme's own forms (see the top of this file). `home` is where the section keeps them; one at a time is lent to the panel and put back.
  // The row is up only while Shopify's Apple Pay button is in the lent form: it is drawn late, and not at all on a device without Apple Pay.
  function forms(selector) {
    if (typeof document === 'undefined' || !selector) return null; let home = null; try { home = document.querySelector(selector); } catch { home = null; } if (!home || !home.querySelector('form[data-fb-pay]')) return null; let lent = null, where = null, apple = null, asked = null;
    const num = v => String(v).replace(/\D/g, ''), mark = () => { if (where) where.classList.toggle('on', Boolean(lent && lent.querySelector(APPLE))); }, watch = typeof MutationObserver === 'undefined' ? null : new MutationObserver(mark);
    const back = () => { if (watch) watch.disconnect(); if (lent) home.append(lent); lent = null; mark(); };
    // asked for once: from the <template> the section left, or else from the page of a thing the shop sells (its cart buttons are on it)
    const settings = page => (asked ||= (async () => { const t = home.querySelector('template'), el = t && t.content && t.content.querySelector('[wallet-configs]'); let a = el ? appleOf(el.getAttribute('wallet-configs')) : null;
      const at = [page, home.dataset && home.dataset.product].find(u => /^\/[\w\-/.%]+$/.test(u || ''));
      if (!a && at && typeof fetch === 'function') { try { const r = await fetch(at, { credentials: 'same-origin' }), m = r.ok ? /wallet-configs="([^"]*)"/.exec(await r.text()) : null; if (m) a = appleOf(plain(m[1])); } catch { a = null; } }
      return (apple = a); })());
    // the button in a form, made again (once) to offer Apple Pay: the same element and settings, with that wallet in `recommended`
    const offer = f => { if (!apple || !f.dataset || f.dataset.fbApple) return; const old = f.querySelector(BUY); if (!old || !old.cloneNode) return; f.dataset.fbApple = '1'; let was = null; try { was = JSON.parse(old.getAttribute('recommended')); } catch { was = null; } if (was && was.name === 'apple_pay') return;
      const fresh = old.cloneNode(false); fresh.setAttribute('recommended', JSON.stringify(apple)); old.replaceWith(fresh); };
    return { show(into, what) { const f = into && what && /^\d+$/.test(String(what.product)) ? [...home.querySelectorAll('form[data-fb-pay]'), ...(lent ? [lent] : [])].find(x => x.dataset.fbPay === String(what.product)) : null; if (!f) { back(); if (into) into.classList.remove('on'); return false; }
        if (lent && lent !== f) back(); lent = f; where = into; const id = f.querySelector('input[name="id"]'); if (id && id.value !== num(what.variant)) { id.value = num(what.variant); id.dispatchEvent(new Event('change', { bubbles: true })); } if (f.parentNode !== into) into.append(f);
        if (watch) { watch.disconnect(); watch.observe(f, { childList: true, subtree: true }); } offer(f); mark(); settings(what.page).then(() => { if (lent === f) { offer(f); mark(); } }); return true; },
      hide(into) { back(); if (into) into.classList.remove('on'); }, mark, settings, get state() { return 'ready'; } };
  }
  // the first that has buttons for the thing; the other is put away
  function either(a, b) { if (!a || !b) return a || b || null; return { show(into, what) { if (a.show(into, what)) { b.hide(null); if (a.mark) a.mark(); return true; } return b.show(into, what) !== false; }, hide(into) { a.hide(into); b.hide(into); }, get state() { return a.state === 'ready' ? 'ready' : b.state; } }; }

  window.FBPay = { create, forms, either, cartBody, usable, appleOf, KIT, TAG, APPLE };
})();
