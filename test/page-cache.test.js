// What the browser may keep (src/page-cache.js): pages asked for every time and answered "use what you have", shared files named by
// fingerprint and kept for good. The checks that matter are the ones against the routes: a file is only named by fingerprint when its
// route sends it exactly as it is on disk, and a page behind a secret link is never kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PAGE_CC, IMMUTABLE_CC, assetFile, assetVersion, versionAssets, isCurrentAsset, fileHash, guardPage, SIGNED_OUT_GUARD, sharedRule } from '../src/page-cache.js';

const SRC = new URL('../src/', import.meta.url);
const read = f => readFileSync(new URL(f, SRC), 'utf8');
const server = read('server.js');
const routeFiles = readdirSync(SRC).filter(f => /routes\.js$/.test(f)).map(read);
// the exceptions the server names (the Studio's joined script, the vendor file), read from the server so this test cannot drift from it
const parts = /const STUDIO_PARTS = \[([^\]]+)\]\.map\(p => `\.\/lab-studio-\$\{p\}\.js`\)/.exec(server);
const STUDIO_PARTS = parts[1].split(',').map(s => `./lab-studio-${s.trim().replace(/'/g, '')}.js`);
const NAMED = Object.fromEntries([...(/const STUDIO_SCRIPTS = \{([\s\S]*?)\};/.exec(server)[1]).matchAll(/'(\/lab\/[^']+)':\s*(?:'([^']+)'|(STUDIO_PARTS))/g)].map(m => [m[1], m[3] ? STUDIO_PARTS : m[2]]));

test('the two kinds of answer a browser may keep', () => {
  assert.equal(PAGE_CC, 'private, no-cache'); // kept, but asked for every time: never shown stale
  assert.match(IMMUTABLE_CC, /immutable/); assert.match(IMMUTABLE_CC, /max-age=31536000/);
});

test('a shared address maps to its file by convention, and nothing else does', () => {
  assert.equal(assetFile('/cue.css'), './cue.css');
  assert.equal(assetFile('/helper.js'), './helper.js');
  assert.equal(assetFile('/lab/nav.js'), './lab-nav.js');
  assert.equal(assetFile('/lab/lab-gl.js'), './lab-gl.js');
  assert.equal(assetFile('/lab/studio-main.js', NAMED), STUDIO_PARTS);
  for (const u of ['/v1/lab/plans', '/fonts/fonts.css', '/icons/icon-192.png', 'https://js.stripe.com/v3/', '/../server.js', '/lab/../server.js', '/a/b.js', '/Cue.css', '/x.json', '']) assert.equal(assetFile(u), null, u);
});

test('a page names its shared files by fingerprint and leaves the rest alone', () => {
  const v = fileHash('./cue.css'); assert.match(v, /^[0-9a-f]{12}$/);
  assert.equal(v, createHash('sha1').update(readFileSync(new URL('./cue.css', SRC))).digest('hex').slice(0, 12));
  const html = '<link rel="stylesheet" href="/cue.css"><script src="/helper.js" defer></script><script src="/lab/nav.js"></script><script src="/helper.js?x=1"></script><script src="https://js.stripe.com/v3/"></script><script src="/no-such-file.js"></script><link rel="manifest" href="/manifest.webmanifest"><a href="/cue.css">not a tag we touch</a>';
  const out = versionAssets(html);
  assert.ok(out.includes(`href="/cue.css?v=${v}"`));
  assert.ok(out.includes(`src="/helper.js?v=${fileHash('./helper.js')}" defer`));
  assert.ok(out.includes(`src="/lab/nav.js?v=${fileHash('./lab-nav.js')}"`));
  assert.ok(out.includes('src="/helper.js?x=1"')); // already carries a query
  assert.ok(out.includes('src="https://js.stripe.com/v3/"'));
  assert.ok(out.includes('src="/no-such-file.js"')); // no file, no fingerprint
  assert.ok(out.includes('<a href="/cue.css">'));
  assert.equal(versionAssets(out), out); // a second pass changes nothing
});

test('only today\'s fingerprint is promised never to change', () => {
  const v = assetVersion('/cue.css');
  assert.equal(isCurrentAsset('/cue.css', v), true);
  assert.equal(isCurrentAsset('/cue.css', 'deadbeef0000'), false);
  assert.equal(isCurrentAsset('/cue.css', ''), false);
  assert.equal(isCurrentAsset('/v1/lab/plans', v), false);
  assert.equal(isCurrentAsset('/lab/studio-main.js', assetVersion('/lab/studio-main.js', NAMED), NAMED), true);
});

test('every file a page names by fingerprint is sent by its route exactly as it is on disk', () => {
  const pages = readdirSync(SRC).filter(f => f.endsWith('.html'));
  const urls = new Set();
  for (const p of pages) for (const m of read(p).matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="(\/[^"?#\s]+\.(?:js|css))"/g)) if (assetFile(m[1], NAMED)) urls.add(m[1]);
  assert.ok(urls.size >= 20, `expected the pages to share at least 20 files, found ${urls.size}`);
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const u of urls) {
    const f = assetFile(u, NAMED);
    if (Array.isArray(f)) { assert.match(server, new RegExp(`app\\.get\\('${esc(u)}',[^\\n]*\\.send\\(studioMain\\(\\)\\)`), u); continue; }
    const re = new RegExp(`app\\.get\\('${esc(u)}',[^\\n]*\\.send\\(readFileSync\\(new URL\\('${esc(f)}',\\s*import\\.meta\\.url\\)(?:,\\s*'utf8')?\\)\\)\\)`);
    assert.ok([server, ...routeFiles].some(s => re.test(s)), `${u} is named by fingerprint, so its route must send ${f} unchanged`);
    assert.match(assetVersion(u, NAMED), /^[0-9a-f]{12}$/, u);
  }
});

test('a page behind a secret link is never kept by the browser', () => {
  const lines = server.split('\n').filter(l => /app\.get\('[^']*:(token|code|handle)\b/.test(l));
  assert.ok(lines.length >= 6);
  for (const l of lines) {
    assert.ok(!/PAGE_CC/.test(l), l.slice(0, 90));
    if (/text\/html/.test(l)) assert.match(l, /no-store/, l.slice(0, 90));
  }
  // and a page written for one person (the short join link with the sender's name on it) is not either
  assert.match(server, /const sendJoinShort=[\s\S]{0,700}'no-store, max-age=0'/);
});

test('a kept page hides itself when it comes back after a sign-out', () => {
  const page = '<!doctype html><html><head><title>x</title></head><body>hi</body></html>';
  const out = guardPage(page);
  assert.ok(out.includes(SIGNED_OUT_GUARD + '</head>'));
  assert.equal(guardPage(out), out); // once
  assert.equal(guardPage('<p>no head</p>'), '<p>no head</p>');
  assert.match(SIGNED_OUT_GUARD, /fb\.admin\.token/); assert.match(SIGNED_OUT_GUARD, /fb\.client\.token/);
  new Function(SIGNED_OUT_GUARD.replace(/^<script>|<\/script>$/g, '').replace('addEventListener', '(function(){})')); // it parses
});

test('behind a CDN, only what a route marks public may be kept there', () => {
  // no marking at all: a picture, a file, an answer from the API
  assert.equal(sharedRule(undefined, 200, false), 'private'); assert.equal(sharedRule('', 200, true), PAGE_CC);
  // marked for the browser only, or not at all: left as it is
  for (const v of ['private, max-age=300', 'no-store', 'no-store, max-age=0', PAGE_CC]) assert.equal(sharedRule(v), v);
  // a rule that forgot to say who may keep it is read as the browser alone
  assert.equal(sharedRule('no-cache'), 'private, no-cache'); assert.equal(sharedRule('max-age=60'), 'private, max-age=60');
  // said out loud: kept, but never a refusal
  assert.equal(sharedRule('public, max-age=300'), 'public, max-age=300'); assert.equal(sharedRule(IMMUTABLE_CC), IMMUTABLE_CC); for (const s of [401, 404, 416, 500]) assert.equal(sharedRule('public, max-age=300', s), 'no-store');
  assert.match(server, /reply\.header\('cache-control', sharedRule\(reply\.getHeader\('cache-control'\), reply\.statusCode, isText\)\)/);
  // nothing somebody uploaded, and nothing read for one person, is marked public
  for (const [i, line] of [...server.split('\n'), ...routeFiles.flatMap(f => f.split('\n'))].entries()) if (/['"`]public, max-age/.test(line)) assert.doesNotMatch(line, /uploadDir|row\.image|req\.auth|storage_name|r\.image/, `line ${i + 1}`);
});
