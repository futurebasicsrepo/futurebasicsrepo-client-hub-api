// A long wait, shown. Served as /wait.js to the pages that have one (the flats' first open, a customs classification).
//
//   FBWait.during(promise, { title, note, progress, steps, delay })
//
// returns the same promise. If it has not settled after `delay` ms (700 by default: a quick answer shows nothing), a small card appears
// with the title, what the work is on right now, and how long it has been going; it goes away when the promise settles.
//
//   progress  an async function that asks the server what the work is on and resolves to { working, label } (src/progress.js). Asked
//             every 1.2 s while the card is up. This is the real step, so it is preferred.
//   steps     [[seconds, 'words'], …]: what to say after that many seconds when the server has nothing to say (an older server, a
//             request that never reaches a noted step). A timetable, shown only as a fallback.
//   note      one plain line under the step: why this takes long and that it is safe to wait.
//
// The card is a status, not a dialog: it takes no focus, blocks nothing, and is announced politely to a screen reader.
(function () {
  if (window.FBWait) return;
  var CSS = '.fbwait{position:fixed;left:50%;bottom:max(24px,env(safe-area-inset-bottom));transform:translate(-50%,12px);z-index:2147483000;width:min(420px,calc(100vw - 32px));box-sizing:border-box;padding:16px 18px 14px;border-radius:18px;background:#141416;color:#f5f5f2;font:400 14px/1.45 "Space Grotesk",system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 18px 50px rgba(20,20,22,.28);opacity:0;transition:opacity .22s ease,transform .22s ease;pointer-events:none}' +
    '.fbwait.on{opacity:1;transform:translate(-50%,0)}' +
    '.fbwait-top{display:flex;align-items:baseline;justify-content:space-between;gap:12px}' +
    '.fbwait-title{font-weight:600;font-size:15px;letter-spacing:-.01em}' +
    '.fbwait-time{font:500 12px/1 "IBM Plex Mono",ui-monospace,monospace;letter-spacing:.06em;color:#39f58a;font-variant-numeric:tabular-nums;white-space:nowrap}' +
    '.fbwait-step{margin-top:6px;min-height:1.45em;color:#f5f5f2}' +
    '.fbwait-note{margin-top:4px;font-size:12.5px;color:rgba(245,245,242,.62)}' +
    '.fbwait-bar{position:relative;height:3px;margin-top:12px;border-radius:3px;background:rgba(245,245,242,.14);overflow:hidden}' +
    '.fbwait-bar i{position:absolute;inset:0 auto 0 0;width:38%;border-radius:3px;background:#39f58a;animation:fbwait-run 1.25s linear infinite}' +
    '@keyframes fbwait-run{0%{transform:translateX(-100%)}100%{transform:translateX(265%)}}' +
    '@media (prefers-reduced-motion:reduce){.fbwait{transition:none}.fbwait-bar i{animation:none;width:100%;opacity:.55}}';
  var styled = false;
  function style() { if (styled) return; styled = true; var s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); }
  function clock(s) { return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60 < 10 ? '0' : '') + (s % 60) + ' s'; }

  function during(promise, o) {
    o = o || {};
    var started = Date.now(), el = null, tick = null, ask = null, asking = false, said = '', over = false, fromServer = false;
    function fallback(sec) { var out = '', st = o.steps || []; for (var i = 0; i < st.length; i++) if (sec >= st[i][0]) out = st[i][1]; return out; }
    function say(words) { if (!el || !words || words === said) return; said = words; el.querySelector('.fbwait-step').textContent = words; }
    function show() {
      if (over || el) return; style();
      el = document.createElement('div'); el.className = 'fbwait'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      el.innerHTML = '<div class="fbwait-top"><span class="fbwait-title"></span><span class="fbwait-time" aria-hidden="true"></span></div><div class="fbwait-step"></div><div class="fbwait-note"></div><div class="fbwait-bar" aria-hidden="true"><i></i></div>';
      el.querySelector('.fbwait-title').textContent = o.title || 'Working';
      var note = el.querySelector('.fbwait-note'); if (o.note) note.textContent = o.note; else note.remove();
      document.body.appendChild(el); requestAnimationFrame(function () { if (el) el.classList.add('on'); });
      var paint = function () { var sec = Math.round((Date.now() - started) / 1000); el.querySelector('.fbwait-time').textContent = clock(sec); if (!fromServer) say(fallback(sec) || (o.title || 'Working') + '…'); };
      paint(); tick = setInterval(paint, 1000);
      if (typeof o.progress === 'function') {
        var poll = function () { if (over || asking) return; asking = true; Promise.resolve().then(o.progress).then(function (p) { if (p && p.working && p.label) { fromServer = true; say(p.label); } }).catch(function () {}).then(function () { asking = false; }); };
        poll(); ask = setInterval(poll, 1200);
      }
    }
    var timer = setTimeout(show, o.delay == null ? 700 : o.delay);
    function done() { over = true; clearTimeout(timer); clearInterval(tick); clearInterval(ask); if (!el) return; var gone = el; el = null; gone.classList.remove('on'); setTimeout(function () { gone.remove(); }, 260); }
    return Promise.resolve(promise).then(function (v) { done(); return v; }, function (e) { done(); throw e; });
  }
  window.FBWait = { during: during };
})();
