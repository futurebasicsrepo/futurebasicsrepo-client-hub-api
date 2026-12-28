// Every button says what it is doing. Loaded on every page (as /feedback.js, before the page's own scripts) so no press goes unanswered:
//   - the moment it is pressed, the button gives a little;
//   - a request the press starts shows on the button while it runs (a sheen and a creeping green line, "Working…" for screen readers),
//     then the line runs home with a green glow when it worked, or turns red with a shake when it did not, with a note at the bottom of the screen that says what failed and why, in the service's own words;
//   - a press whose work fails without saying so (an error nobody caught) is reported the same way;
//   - work that takes more than a moment is said on the button itself: three pulsing dots and what it is doing ("Designing three
//     concepts…", "Saving…", "Thinking…"). A page's own "working on it" line (a status line ending in …) is taken into the button rather
//     than shown further down the page; the page's answer when the work is done shows where it always did.
//   - a save that could not reach the service, or that the service could not finish, says so in plain words and that the work is still on the
//     page (never "Failed to fetch" or "Internal Server Error"); while the device is offline a strip at the top says so, and goes when it is back;
//   - a page with unsaved work asks before it is left: FBN.guard(() => there is unsaved work).
// Pages can say more themselves: FBN.toast(text, 'ok' | 'err' | 'info'), and FBN.run(button, async () => …, { done, failed }) for work that
// is not a request. A button with data-fb="off" is left alone (one that already shows its own progress); data-fb-busy="Drawing…" names
// what it does while it works.
(function () {
  if (window.FBN) return;
  // the look: no spinner. While the work runs the button keeps its words and a light sheen sweeps across it over a thin green line that
  // creeps forward along its bottom edge; done, the line runs home and the button glows green for a moment; failed, the line turns red and
  // the button shakes. Notes rise from the bottom as dark glass with a hairline that drains while they stay.
  const css = `
.fbn-stack{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2147483000;display:grid;gap:10px;justify-items:center;pointer-events:none;width:min(560px,calc(100vw - 32px))}
.fbn-toast{--fbn-c:#4bff9a;--fbn-ms:2600ms;position:relative;overflow:hidden;pointer-events:none;display:flex;gap:12px;align-items:center;color:#f4f4f2;background:rgba(20,20,22,.86);-webkit-backdrop-filter:blur(14px) saturate(1.4);backdrop-filter:blur(14px) saturate(1.4);border:1px solid rgba(255,255,255,.09);border-radius:18px;padding:10px 12px 10px 10px;font:500 14px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.005em;box-shadow:0 18px 40px -12px rgba(0,0,0,.45),0 0 0 1px rgba(0,0,0,.04);max-width:100%;animation:fbnRise .42s cubic-bezier(.2,1.3,.4,1) both}
.fbn-toast.err{--fbn-c:#ff6b5a;--fbn-ms:9000ms}.fbn-toast.info{--fbn-c:#8fb0ff}
.fbn-toast::after{content:"";position:absolute;left:18px;right:18px;bottom:0;height:2px;border-radius:2px;background:var(--fbn-c);opacity:.7;transform-origin:left;animation:fbnDrain var(--fbn-ms) linear forwards}
.fbn-toast .ic{flex:none;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:800;background:var(--fbn-c);color:#141416;box-shadow:0 0 14px -2px var(--fbn-c);animation:fbnPop .5s .08s cubic-bezier(.3,1.6,.5,1) both}
.fbn-toast b{font-weight:700}.fbn-toast button{all:unset;pointer-events:auto;cursor:pointer;opacity:.55;font-size:17px;line-height:1;padding:2px 6px;border-radius:50%}.fbn-toast button:hover{opacity:1;background:rgba(255,255,255,.1)}
.fbn-toast.out{animation:fbnSink .28s ease-in forwards}
.fbn-busy:disabled,.fbn-busy[disabled]{opacity:1!important;cursor:progress!important}
.fbn-thinking{white-space:nowrap}.fbn-th{display:inline-flex;align-items:center;justify-content:center;gap:7px;position:relative;z-index:3}
.fbn-dots{display:inline-flex;gap:3px;flex:none}.fbn-dots i{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.25;animation:fbnDot 1.1s ease-in-out infinite}.fbn-dots i:nth-child(2){animation-delay:.16s}.fbn-dots i:nth-child(3){animation-delay:.32s}
@keyframes fbnDot{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-2px)}}
.fbn-hush{display:none!important}
.fbn-busy{position:relative!important;overflow:hidden!important;isolation:isolate;cursor:progress!important}
.fbn-busy::before{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;background:linear-gradient(105deg,transparent 30%,rgba(255,255,255,.55) 48%,rgba(75,255,154,.35) 52%,transparent 70%);background-size:250% 100%;mix-blend-mode:soft-light;animation:fbnSheen 1.15s cubic-bezier(.45,.05,.35,1) infinite}
.fbn-busy::after{content:"";position:absolute;left:14%;right:14%;bottom:4px;height:3px;border-radius:3px;z-index:2;pointer-events:none;background:linear-gradient(90deg,#17a34a,#4bff9a);box-shadow:0 0 8px #4bff9a;transform-origin:left;animation:fbnCreep 9s cubic-bezier(.08,.75,.2,1) forwards}
.fbn-ok{position:relative;overflow:hidden;animation:fbnGlow .9s ease-out}
.fbn-ok::after{content:"";position:absolute;left:14%;right:14%;bottom:4px;height:3px;border-radius:3px;pointer-events:none;background:#4bff9a;box-shadow:0 0 10px #4bff9a;transform-origin:left;animation:fbnHome .55s cubic-bezier(.3,.9,.3,1) forwards}
.fbn-err{position:relative;overflow:hidden;animation:fbnShake .42s cubic-bezier(.36,.07,.19,.97);box-shadow:0 0 0 2px rgba(255,107,90,.9),0 0 18px -4px #ff6b5a!important}
.fbn-err::after{content:"";position:absolute;left:14%;right:14%;bottom:4px;height:3px;border-radius:3px;pointer-events:none;background:#ff6b5a;box-shadow:0 0 8px #ff6b5a}
.fbn-press{transform:scale(.965);transition:transform .09s cubic-bezier(.3,.7,.4,1.4)}
@keyframes fbnSheen{from{background-position:120% 0}to{background-position:-120% 0}}
@keyframes fbnCreep{from{transform:scaleX(0)}to{transform:scaleX(.92)}}
@keyframes fbnHome{0%{transform:scaleX(.6);opacity:1}55%{transform:scaleX(1);opacity:1}100%{transform:scaleX(1);opacity:0}}
@keyframes fbnGlow{0%{box-shadow:0 0 0 0 rgba(75,255,154,.75)}100%{box-shadow:0 0 0 12px rgba(75,255,154,0)}}
@keyframes fbnShake{10%,90%{transform:translateX(-1px)}20%,80%{transform:translateX(3px)}30%,50%,70%{transform:translateX(-5px)}40%,60%{transform:translateX(5px)}}
@keyframes fbnRise{from{opacity:0;transform:translateY(18px) scale(.94)}}
@keyframes fbnSink{to{opacity:0;transform:translateY(10px) scale(.97)}}
@keyframes fbnPop{from{transform:scale(0) rotate(-45deg)}}
@keyframes fbnDrain{from{transform:scaleX(1)}to{transform:scaleX(0)}}
@media (prefers-reduced-motion:reduce){.fbn-busy::before{animation:none;background:rgba(75,255,154,.12)}.fbn-busy::after{animation:none;transform:scaleX(.5)}.fbn-toast,.fbn-toast .ic,.fbn-toast.out,.fbn-err,.fbn-ok,.fbn-ok::after,.fbn-dots i{animation:none}.fbn-press{transform:none}}
.fbn-down{position:fixed;top:0;left:0;right:0;z-index:2147483001;background:#141416;color:#fff;font:500 13px/1.35 system-ui,sans-serif;padding:9px 16px;text-align:center;box-shadow:0 6px 24px rgba(20,20,22,.18)}.fbn-down::before{content:'';display:inline-block;width:7px;height:7px;border-radius:50%;background:#ffb020;margin-right:9px;vertical-align:1px}
@media print{.fbn-stack,.fbn-down{display:none}}`;
  // the words, in the page's language when it sets window.FBN_STRINGS (the factory page does)
  const EN = { working: 'Working…', thinking: 'Thinking', saving: 'Saving', sending: 'Sending', removing: 'Removing', uploading: 'Uploading', preparing: 'Preparing', copying: 'Copying', done: 'done', failed: 'did not work', offline: 'could not reach the service. Check your connection and try again.', kept: 'Nothing is lost: what you changed is still on this page.', down: 'You are offline. What you change stays on this page: save it when you are back online.', back: 'Back online', wrong: 'Something went wrong', dismiss: 'Dismiss' };
  const words = new Proxy(EN, { get: (o, k) => (window.FBN_STRINGS || {})[k] || o[k] });
  let stack = null;
  const ready = () => {
    if (stack) return stack;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    stack = document.createElement('div'); stack.className = 'fbn-stack'; stack.setAttribute('aria-live', 'polite'); document.body.appendChild(stack);
    return stack;
  };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // a note at the bottom of the screen; the same note twice in a row is shown once
  let lastNote = '', lastAt = 0;
  function toast(text, kind = 'ok', ms) {
    if (!document.body) return;
    const t = String(text || '').slice(0, 400); if (!t) return;
    if (t === lastNote && Date.now() - lastAt < 2500) return; lastNote = t; lastAt = Date.now();
    const box = ready(), el = document.createElement('div');
    el.className = `fbn-toast ${kind}`; el.setAttribute('role', kind === 'err' ? 'alert' : 'status');
    el.innerHTML = `<span class="ic" aria-hidden="true">${kind === 'err' ? '!' : kind === 'info' ? 'i' : '✓'}</span><span>${esc(t)}</span><button type="button" aria-label="${esc(words.dismiss)}">×</button>`;
    el.querySelector('button').onclick = () => el.remove();
    box.appendChild(el); while (box.children.length > 4) box.firstChild.remove();
    const life = ms || (kind === 'err' ? 9000 : 2600); el.style.setProperty('--fbn-ms', life + 'ms');
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, life);
  }
  const labelOf = b => String(b.getAttribute('aria-label') || b.dataset.fbLabel || b.textContent || b.value || b.title || '').replace(/\s+/g, ' ').trim().slice(0, 48);
  // what a button says while it works: what the page said it is doing (its first words), the button's own data-fb-busy, or a verb
  // that fits the button ("Save" saves), else Thinking
  const VERBS = [[/^(save|keep|update)/i, 'saving'], [/^(send|email|share|invite|reply)/i, 'sending'], [/^(delete|remove|drop|archive)/i, 'removing'], [/upload|^add (a )?(photo|file|picture)/i, 'uploading'], [/^(download|export|print)/i, 'preparing'], [/^copy/i, 'copying']];
  const busyWords = (b, said, l) => { if (said) return said; if (b.dataset.fbBusy) return b.dataset.fbBusy; if (/(…|\.\.\.)$/.test(l)) return l; const v = VERBS.find(([r]) => r.test(l)); return (v ? words[v[1]] : words.thinking) + '…'; };
  const firstWords = t => { t = String(t).replace(/\s+/g, ' ').trim().replace(/(…|\.\.\.)$/, ''); t = t.split(/(?:[.:;!?]\s|,\s|\s[–—(]\s?)/)[0].trim(); if (t.length > 34) t = t.slice(0, 33).replace(/\s+\S*$/, ''); return t ? t + '…' : ''; };
  // the button's state while its work runs
  const pending = new WeakMap(), think = new WeakMap(), THINK_AFTER = 300;
  function thinking(b) {
    const st = think.get(b); if (!st || st.on || !pending.get(b) || !b.isConnected || b.tagName === 'INPUT') return;
    st.on = true; st.minW = b.style.minWidth; b.style.minWidth = Math.ceil(b.getBoundingClientRect().width) + 'px';
    st.kept = document.createDocumentFragment(); while (b.firstChild) st.kept.appendChild(b.firstChild);
    st.el = document.createElement('span'); st.el.className = 'fbn-th'; st.el.innerHTML = '<span class="fbn-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="fbn-tl"></span>';
    st.el.lastChild.textContent = busyWords(b, st.said, st.label); b.appendChild(st.el); b.classList.add('fbn-thinking');
  }
  function settle(b) {
    const st = think.get(b); if (!st) return; clearTimeout(st.timer); think.delete(b); if (!st.on) return;
    // the page may have put new words on the button while it worked: then those stay
    if (st.el.parentNode === b) { st.el.remove(); if (!b.firstChild) b.appendChild(st.kept); }
    b.style.minWidth = st.minW; b.classList.remove('fbn-thinking');
  }
  function begin(b, said) {
    if (!b || b.dataset.fb === 'off') return;
    pending.set(b, (pending.get(b) || 0) + 1);
    let st = think.get(b); if (!st) { ready(); st = { on: false, label: labelOf(b) }; think.set(b, st); st.timer = setTimeout(() => thinking(b), THINK_AFTER); }
    b.classList.remove('fbn-ok', 'fbn-err'); b.classList.add('fbn-busy'); b.setAttribute('aria-busy', 'true');
    if (b.dataset.fbTitle === undefined) { b.dataset.fbTitle = b.getAttribute('title') || ''; b.setAttribute('title', words.working); }
    if (said) say(b, said);
  }
  // put the page's words for the work on the button (and the whole line in its tooltip)
  function say(b, text) {
    const st = think.get(b); if (!st) return; st.said = firstWords(text) || st.said; b.setAttribute('title', String(text).replace(/\s+/g, ' ').trim());
    if (st.on && st.el.parentNode === b) st.el.lastChild.textContent = busyWords(b, st.said, st.label);
  }
  const failedOn = new WeakSet();
  function end(b, ok) {
    if (!b || b.dataset.fb === 'off') return;
    // a press can own more than one request (a refresh the page starts within the moment counts too): when the last ends, the button
    // says it failed if any of them did, never a tick over a failure
    if (!ok) failedOn.add(b);
    const n = (pending.get(b) || 1) - 1; pending.set(b, n); if (n > 0) return;
    ok = ok && !failedOn.has(b); failedOn.delete(b);
    settle(b); b.classList.remove('fbn-busy'); b.removeAttribute('aria-busy');
    if (b.dataset.fbTitle !== undefined) { if (b.dataset.fbTitle) b.setAttribute('title', b.dataset.fbTitle); else b.removeAttribute('title'); delete b.dataset.fbTitle; }
    const cls = ok ? 'fbn-ok' : 'fbn-err'; b.classList.add(cls); setTimeout(() => b.classList.remove(cls), ok ? 1000 : 1800);
  }
  // the button pressed last: a request that starts within a moment of the press belongs to it
  let last = null;
  const pressable = 'button, [role="button"], a.btn, input[type="submit"], input[type="button"], summary';
  // a press inside a small question the page asks first (a dialog: "Anything to steer the concepts?") keeps the button that asked it, so
  // when the dialog closes the work shows on that button, not on a Continue that is gone
  const pressed = b => { const dlg = b.closest('dialog,[role="dialog"]'), prev = last && last.b === b ? last.prev : last && last.b.isConnected && dlg && !dlg.contains(last.b) && Date.now() - last.at < 600000 ? (last.prev || last) : null; last = { b, label: labelOf(b), at: Date.now(), prev }; };
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest(pressable); if (!b || b.disabled) return;
    pressed(b);
    b.classList.add('fbn-press'); setTimeout(() => b.classList.remove('fbn-press'), 120);
  }, true);
  document.addEventListener('submit', e => { const b = e.submitter || e.target.querySelector('[type="submit"]'); if (b) pressed(b); }, true);
  const gone = b => { const dlg = b.closest('dialog'); return !b.isConnected || (dlg && !dlg.open); };
  // a tab only shows something: a save or a "Saving…" line that starts just after it is pressed is the page's own (an autosave), not the tab's
  const shows = b => b.getAttribute('role') === 'tab';
  const owner = () => { if (!last || Date.now() - last.at >= 1500) return null; return last.prev && last.prev.b.isConnected && gone(last.b) ? { ...last.prev, at: last.at } : last; };
  // a press that asks first (confirm, prompt) starts its work when the question is answered, not when the button was pressed
  for (const k of ['confirm', 'prompt', 'alert']) { const f = window[k]; if (typeof f === 'function') window[k] = function () { const r = f.apply(window, arguments); if (last && Date.now() - last.at < 600000) last.at = Date.now(); return r; }; }
  // what the service said went wrong (its JSON error, or a line of its text)
  async function reason(r) {
    // the service's own words, unless they are only the name of the status ("Internal Server Error"), which tells a designer nothing
    const bare = t => /^(internal server error|bad gateway|service unavailable|gateway time-?out|unknown error|error)\.?$/i.test(String(t).trim());
    try { const j = await r.clone().json(); if (j && (j.error || j.message) && !bare(j.error || j.message)) return String(j.error || j.message); } catch { /* not JSON */ }
    try { const t = (await r.clone().text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); if (t && t.length < 160 && !bare(t) && !/^[{\[]/.test(t)) return t; } catch { /* no body */ }
    return r.status === 401 ? 'you are signed out: sign in again' : r.status === 403 ? 'you do not have access to this' : r.status === 404 ? 'it was not found (it may have been removed)' : r.status === 413 ? 'the file is too large' : r.status === 429 ? 'too many tries: wait a moment and try again' : r.status >= 500 ? `the service had a problem (${r.status}); try again in a moment. ${words.kept}` : `${words.failed} (${r.status})`;
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase(), who = owner();
    // a request that never reached the service fails in the browser's words ("Failed to fetch", "Load failed"): say it in ours, for every
    // caller, so a page that shows the error's message shows something a person can act on. Still a TypeError, with the browser's as its cause.
    const plain = err => { if (err instanceof TypeError && err.name !== 'AbortError' && !err.fbn) { const e2 = new TypeError(`${words.offline.charAt(0).toUpperCase()}${words.offline.slice(1)}${method !== 'GET' ? ' ' + words.kept : ''}`); e2.cause = err; e2.fbn = true; return e2; } return err; };
    if (!who || (method !== 'GET' && shows(who.b)) || (init && init.headers && (init.headers['x-fb'] === 'off'))) return realFetch(input, init).catch(err => { throw plain(err); });
    // A press that failed stays failed until the button is pressed again. For a second and a half after a press, every request the page
    // starts is the press's: a refresh that began just after the failed one had ended used to clear the red mark and put a tick there.
    const press = last; begin(who.b);
    return realFetch(input, init).then(async r => {
      if (!r.ok && press) press.failed = true;
      end(who.b, r.ok && !(press && press.failed));
      if (!r.ok) toast(`${who.label ? who.label + ': ' : ''}${await reason(r)}`, 'err');
      else if (method !== 'GET' && who.b.dataset.fbDone !== 'off') toast(who.b.dataset.fbDone || `${who.label || 'That'}: ${words.done}`, 'ok');
      return r;
    }, err => {
      if (press) press.failed = true;
      end(who.b, false);
      if (!(err && err.name === 'AbortError')) toast(`${who.label ? who.label + ': ' : ''}${words.offline}${method !== 'GET' ? ' ' + words.kept : ''}`, 'err');
      throw plain(err);
    });
  };
  // a page that breaks tells the service (POST /v1/public/client-errors → the failure log on the platform health page): a few per page; only a fault
  // in the page's own code (a thrown TypeError, a missing name), never a request that did not get through (the connection's doing) or the
  // service's own answer ("the daily limit is reached"), which the person was already told
  let told = 0;
  const tell = (message, where) => { if (told >= 5 || !message) return; told++; try { const body = JSON.stringify({ message: String(message).slice(0, 300), page: location.pathname, where: String(where || '').slice(0, 160) }); if (!(navigator.sendBeacon && navigator.sendBeacon('/v1/public/client-errors', new Blob([body], { type: 'application/json' })))) realFetch('/v1/public/client-errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {}); } catch { /* telling must never break the page */ } };
  window.addEventListener('error', e => { if (e && e.message && !/^Script error\.?$/.test(e.message)) tell(e.message, `${String(e.filename || '').split('/').pop().split('?')[0]}:${e.lineno || 0}`); });
  window.addEventListener('unhandledrejection', e => { const err = e.reason; if (!err || err.name === 'AbortError' || err.fbn || (err instanceof TypeError && /fetch|network|load failed/i.test(err.message || ''))) return; if (!(err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError || err instanceof SyntaxError)) return; tell(`${err.name}: ${err.message}`, 'promise'); });
  // a press whose work failed and nobody caught it
  window.addEventListener('unhandledrejection', e => {
    const err = e.reason; if (err && err.name === 'AbortError') return;
    const who = owner() || (last && Date.now() - last.at < 60000 ? last : null); if (!who) return;
    toast(`${who.label ? who.label + ': ' : ''}${(err && err.message) || words.wrong}`, 'err');
  });
  window.addEventListener('error', e => { const who = owner(); if (!who || !e.message) return; toast(`${who.label ? who.label + ': ' : ''}${words.wrong} (${String(e.message).replace(/^Uncaught\s+/, '').slice(0, 120)})`, 'err'); });
  // the page's own "working on it" line (a status line ending in …, written as a press starts its work) goes onto the button instead;
  // it shows again as soon as the page writes its answer there
  const hushed = new WeakMap(), STATUS = '.msg,[role="status"]', progress = t => /(…|\.\.\.)$/.test(t);
  const busyOwner = () => { const w = owner(); if (w) return w.b; return last && pending.get(last.b) > 0 && Date.now() - last.at < 20000 ? last.b : null; };
  function watch() {
    new MutationObserver(list => {
      const seen = new Set();
      for (const m of list) {
        const n = m.target.nodeType === 1 ? m.target : m.target.parentElement, el = n && n.closest(STATUS);
        if (!el || seen.has(el) || el.closest('.fbn-stack,button,[role="button"]')) continue; seen.add(el);
        const t = (el.textContent || '').trim();
        // which line is kept back is remembered here, not read off its class: a page that sets the line's className with its answer would
        // otherwise leave the button working until the two-minute limit
        if (hushed.has(el)) {
          if (progress(t)) { el.classList.add('fbn-hush'); const was = hushed.get(el), b = pending.get(was) ? was : busyOwner(); if (b) say(b, t); continue; }
          // the answer: the line shows again, and work the page ran without a request (begun here) is over
          el.classList.remove('fbn-hush'); const b = hushed.get(el); hushed.delete(el); if (b && b.dataset.fbLocal) { delete b.dataset.fbLocal; end(b, !el.classList.contains('bad')); } continue;
        }
        if (!t || !progress(t)) continue;
        const b = busyOwner(); if (!b || shows(b) || b.dataset.fb === 'off' || el.contains(b) || b.tagName === 'INPUT') continue;
        if (pending.get(b)) say(b, t); else { b.dataset.fbLocal = '1'; begin(b, t); setTimeout(() => { if (b.dataset.fbLocal) { delete b.dataset.fbLocal; end(b, true); } }, 120000); }
        el.classList.add('fbn-hush'); hushed.set(el, b);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }
  if (document.body) watch(); else document.addEventListener('DOMContentLoaded', watch);
  // for work that is not a request: FBN.run(button, async () => …, { done: 'Copied', failed: 'Could not copy' })
  async function run(b, fn, o = {}) {
    begin(b);
    try { const v = await fn(); end(b, true); if (o.done) toast(o.done, 'ok'); return v; }
    catch (err) { end(b, false); toast(`${o.failed || (b && labelOf(b)) || words.wrong}: ${(err && err.message) || words.failed}`, 'err'); throw err; }
  }
  // offline: a strip across the top for as long as the device has no connection, so a save is not tried into nothing
  let down = null;
  const framed = (() => { try { return window.top !== window; } catch { return true; } })();
  const setDown = off => { if (!document.body || framed) return; if (off && !down) { ready(); down = document.createElement('div'); down.className = 'fbn-down'; down.setAttribute('role', 'status'); down.textContent = words.down; document.body.appendChild(down); } else if (!off && down) { down.remove(); down = null; toast(words.back, 'ok', 2500); } };
  window.addEventListener('offline', () => setDown(true)); window.addEventListener('online', () => setDown(false));
  if (navigator.onLine === false) (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', () => setDown(true)) : setDown(true));
  // unsaved work: a page says when it has some, and the browser asks before the page is left
  const guards = [];
  window.addEventListener('beforeunload', e => { if (guards.some(f => { try { return Boolean(f()); } catch { return false; } })) { e.preventDefault(); e.returnValue = ''; } });
  const guard = f => { if (typeof f === 'function') guards.push(f); };
  window.FBN = { toast, run, begin, end, guard };
})();
