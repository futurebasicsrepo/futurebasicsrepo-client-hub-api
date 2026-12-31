/* City Circuit: what people say, out loud (docs/race.md, "What people say").
 *
 * The voices were made by an open voice model (scripts/race/voices): one short file for each speaker, src/race/voices/<who>.mp3, and voices.json with
 * where each of their lines begins and ends and its words. With the sound off, or a file that did not come, the words are shown for as long as they
 * would have taken to say.
 *
 *   FBVoice.create({ assets, context, on }) → { load([who]), say(who, key, { gain, pan }) → { text, secs, level() } | null, hush(), has(who, key) }
 *   level(): how loud they are at this moment, 0 to 1, for the mouth and the hands; shape(): [wide, round], what the mouth is doing (see decode)
 */
(function () {
  'use strict';
  const RATE = 40; // how many times a second the loudness is kept
  function create(o) {
    let index = null; const raw = {}, ready = {}, going = new Set(), book = fetch(o.assets + '/voices/voices.json').then(r => (r.ok ? r.json() : {})).catch(() => ({})).then(j => (index = j));
    const decode = who => { const A = o.context(); if (!A || !raw[who] || ready[who]) return; ready[who] = { wait: true }; A.decodeAudioData(raw[who].slice(0)).then(buf => { const d = buf.getChannelData(0), n = Math.floor(buf.sampleRate / RATE), loud = new Float32Array(Math.ceil(d.length / n)), hiss = new Float32Array(loud.length); let top = 0.001; for (let i = 0; i < loud.length; i++) { let s = 0; for (let j = i * n, e = Math.min(d.length, j + n); j < e; j += 3) s += d[j] * d[j]; loud[i] = Math.sqrt(s / (n / 3)); top = Math.max(top, loud[i]); let x = 0; for (let j = i * n + 1, e = Math.min(d.length, i * n + n); j < e; j++) if ((d[j] > 0) !== (d[j - 1] > 0)) x++; hiss[i] = x * RATE / 2; /* how often it crosses nothing: about 300 for an "oo", 700 for an "ah", 1,500 and up for an "ee" or an "s" */ } for (let i = 0; i < loud.length; i++) loud[i] = Math.min(1, loud[i] / top * 1.35); ready[who] = { buf, loud, hiss }; }).catch(() => { delete ready[who]; delete raw[who]; }); };
    return {
      load(list) { return book.then(() => Promise.all(list.map(who => raw[who] || fetch(`${o.assets}/voices/${who}.mp3`).then(r => (r.ok ? r.arrayBuffer() : null)).then(b => { if (b) { raw[who] = b; decode(who); } }).catch(() => {})))); },
      has: (who, key) => Boolean(index && index[who] && index[who][key]),
      say(who, key, x = {}) {
        const line = index && index[who] && index[who][key]; if (!line) return null; const [at, secs, text] = line, A = o.context(), t0 = performance.now(); decode(who); const v = ready[who];
        const quietly = { text, secs, level: () => { const t = (performance.now() - t0) / 1000; return t > secs ? 0 : Math.max(0, 0.45 + 0.4 * Math.sin(t * 15) + 0.15 * Math.sin(t * 31)); } }; quietly.shape = () => { const t = (performance.now() - t0) / 1000; return [Math.max(0, Math.sin(t * 9.1)), Math.max(0, -Math.sin(t * 7.3))]; }; if (!A || A.state !== 'running' || !o.on() || !v || !v.buf) return quietly;
        const src = A.createBufferSource(), g = A.createGain(), pan = A.createStereoPanner ? A.createStereoPanner() : null; src.buffer = v.buf; g.gain.value = x.gain ?? 1; src.connect(g); if (pan) { pan.pan.value = Math.max(-1, Math.min(1, x.pan || 0)); g.connect(pan); pan.connect(A.destination); } else g.connect(A.destination);
        const start = A.currentTime; src.start(0, Math.max(0, at - 0.02), secs + 0.14); going.add(src); src.onended = () => going.delete(src);
        return { text, secs, level: () => { const t = A.currentTime - start; return t < 0 || t > secs ? 0 : v.loud[Math.floor((at + t) * RATE)] || 0; }, shape: () => { const h = v.hiss[Math.floor((at + A.currentTime - start) * RATE)] || 700; return [Math.max(0, Math.min(1, (h - 850) / 900)), Math.max(0, Math.min(1, (560 - h) / 260))]; }, stop() { try { src.stop(); } catch { /* it had ended */ } } };
      },
      hush() { for (const s of going) try { s.stop(); } catch { /* it had ended */ } going.clear(); } };
  }
  window.FBVoice = { create };
})();
