// What a browser may keep between visits, so a second visit does not download the hub again.
//
// Two rules, both safe against a stale page:
//
//  1. A page (the HTML shell of the console, the hub, the Lab …) is the same file for everyone and holds nobody's data: what a person sees is
//     fetched afterwards with their sign-in. It is sent as PAGE_CC, "keep it, but ask before using it": the browser asks every time, the
//     server answers 304 ("use what you have") when the file has not changed (the ETag hook in server.js), and sends the new one when it
//     has. Nothing is ever shown stale; only the sending of ~60 to 100 KB is saved. Pages reached by a secret link (/sign/:token,
//     /lab/share/:token …) and anything built for one person stay no-store.
//
//  2. A shared file a page loads (/cue.css, /helper.js, /console-nav.js, /lab/nav.js …) is named in the page with a fingerprint of its
//     bytes: /cue.css?v=3f9a1c0b2d4e. A changed file is a new address, so an address's bytes never change and the browser keeps it for a
//     year without asking (IMMUTABLE_CC). The page itself is asked for every time (rule 1), so a deploy is picked up on the next visit.
//
// Only files a route sends exactly as they are on disk are named this way; test/page-cache.test.js checks every one against its route.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

export const PAGE_CC = 'private, no-cache';
export const IMMUTABLE_CC = 'public, max-age=31536000, immutable';

// A CDN stands in front of the hub (Railway's, docs/speed.md) and keeps whatever it is not told to leave alone, a picture with no marking
// included. So only an answer a route has marked public may be kept there: anything else goes out private, whatever it is and whoever
// forgot to say so, and a refusal is never kept at all.
export function sharedRule(cc, status = 200, text = false) {
  const v = String(cc || '').trim();
  if (!v) return text ? PAGE_CC : 'private';
  if (/\b(private|no-store)\b/i.test(v)) return v;
  if (!/\bpublic\b/i.test(v)) return `private, ${v}`;
  return status >= 400 ? 'no-store' : v;
}

const HERE = new URL('.', import.meta.url);
const hashes = new Map();
// a short fingerprint of one file, or of several joined in order (the Studio's own script is five files served as one); '' when a file is missing
export function fileHash(files, base = HERE) {
  try {
    const fs = [].concat(files), key = fs.join('+');
    const k = fs.map(x => { const st = statSync(new URL(x, base)); return `${x}|${st.mtimeMs}|${st.size}`; }).join(';');
    const had = hashes.get(key); if (had?.k === k) return had.v;
    const h = createHash('sha1'); for (const x of fs) h.update(readFileSync(new URL(x, base)));
    const v = h.digest('hex').slice(0, 12); hashes.set(key, { k, v }); return v;
  } catch { return ''; }
}

// The file behind a shared address, by the two conventions the routes follow, or null when the address is not one of them:
//   /name.js, /name.css   → ./name.js, ./name.css
//   /lab/name.js          → ./lab-name.js, or ./name.js when the name already starts with lab-
// `named` holds the exceptions (the Studio's joined script, the vendor file).
export function assetFile(url, named = {}) {
  const u = String(url || '');
  if (Object.prototype.hasOwnProperty.call(named, u)) return named[u];
  let m = /^\/([a-z0-9][a-z0-9-]*\.(?:js|css))$/.exec(u); if (m) return './' + m[1];
  m = /^\/lab\/([a-z0-9][a-z0-9-]*\.js)$/.exec(u); if (m) return m[1].startsWith('lab-') ? './' + m[1] : './lab-' + m[1];
  return null;
}

// the fingerprint an address should carry right now, or '' when it is not a shared file we name
export function assetVersion(url, named = {}, base = HERE) { const f = assetFile(url, named); return f ? fileHash(f, base) : ''; }

// Name every shared script and stylesheet in a page by its fingerprint. An address that already carries a query, an outside address and a
// file we do not know are left exactly as they are.
export function versionAssets(html, named = {}, base = HERE) {
  return String(html).replace(/(<(?:script|link)\b[^>]*?\s(?:src|href)=")(\/[^"?#\s]+\.(?:js|css))(")/g, (all, a, u, b) => { const v = assetVersion(u, named, base); return v ? `${a}${u}?v=${v}${b}` : all; });
}

// Is this request for a shared file under its current fingerprint? Only then may the answer be kept for good: an old or made-up ?v= gets
// today's bytes but not the promise that they never change.
export function isCurrentAsset(path, v, named = {}, base = HERE) { const want = assetVersion(path, named, base); return !!want && String(v || '') === want; }

// A page kept by the browser can come back from its back/forward memory exactly as it was left, data and all. After a sign-out that must
// not happen on a shared computer: a page that was opened signed in and is shown again signed out hides itself and loads afresh (and so
// goes to the sign-in). Added to every page sent as PAGE_CC.
export const SIGNED_OUT_GUARD = `<script>(function(){function h(){try{return !!(localStorage.getItem('fb.admin.token')||localStorage.getItem('fb.client.token'))}catch(e){return false}}var was=h();addEventListener('pageshow',function(e){if(e.persisted&&was&&!h()){document.documentElement.style.visibility='hidden';location.reload()}})})()</script>`;
export function guardPage(html) { const s = String(html); if (s.includes("addEventListener('pageshow',function(e){if(e.persisted&&was")) return s; const i = s.search(/<\/head>/i); return i < 0 ? s : s.slice(0, i) + SIGNED_OUT_GUARD + s.slice(i); }
