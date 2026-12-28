/* City Circuit: the radio (docs/race.md, "The radio").
 *
 * Four stations. Every recording is in the public domain: either its maker gave it to everyone (CC0), or it was made in the United States before 1926
 * by people long dead, so neither the tune nor the record is anybody's. Where each came from is in src/race/radio/README.md, and a test fails if a
 * track has no entry there. Only the track that is playing is fetched.
 *
 *   FBRadio.create({ assets, store, context, on, tell }) → { play, pause, next, tune, station, track }
 *     context(): the game's AudioContext, or null; on(): whether sound is on; tell(station, track): called when either changes
 */
(function () {
  'use strict';
  const STATIONS = [
    { id: 'grandprix', name: 'Grand Prix', tracks: [['gp-rocknroll', 'Rock\'n Roll Circuit', 'Komiku'], ['gp-punk', 'Punk Rock Circuit', 'Komiku'], ['gp-flamenco', 'Flamenco Circuit', 'Komiku'], ['gp-metal', 'Metal Circuit', 'Komiku']] },
    { id: 'disco', name: 'Roller Disco', tracks: [['disco-roller', 'Roller Fever', 'Loyalty Freak Music'], ['disco-feet', 'Can\'t Stop My Feet!', 'Loyalty Freak Music'], ['disco-robot', 'Dance Robot Activate', 'Loyalty Freak Music']] },
    { id: 'late', name: 'Late Drive', tracks: [['late-sweet', 'Sweet You', 'Loyalty Freak Music'], ['late-beach', 'Beach', 'Loyalty Freak Music'], ['late-standing', 'Standing', 'Loyalty Freak Music']] },
    { id: 'ragtime', name: 'Ragtime', tracks: [['rag-maple', 'Maple Leaf Rag, 1907', 'Vess L. Ossman\'s Banjo Orchestra'], ['rag-castle', 'Castle House Rag, 1914', 'Europe\'s Society Orchestra'], ['rag-shreveport', 'Shreveport Stomp, 1924', 'Jelly Roll Morton']] }
  ];
  const LEVEL = 0.34; // under the engine, over the wind
  function create(o) {
    let el = null, vol = null, at = null, k = -1, want = false, missed = 0; const saved = o.store.get('fbrace.radio', STATIONS[0].id), find = id => STATIONS.find(s => s.id === id) || null; at = saved === 'off' ? null : find(saved) || STATIONS[0];
    const tell = () => { if (o.tell) o.tell(at, at && k >= 0 ? at.tracks[k] : null); };
    // the sound goes through the game's own mixer where there is one, since a phone does not let a page set the volume of a player
    const player = () => { if (el) return el; el = new Audio(); el.crossOrigin = 'anonymous'; el.preload = 'auto'; el.setAttribute('playsinline', ''); const A = o.context && o.context(); if (A) { try { vol = A.createGain(); vol.gain.value = LEVEL; A.createMediaElementSource(el).connect(vol); vol.connect(A.destination); } catch { vol = null; } } if (!vol) el.volume = LEVEL;
      el.addEventListener('ended', () => { missed = 0; next(); }); el.addEventListener('playing', () => { missed = 0; }); el.addEventListener('error', () => { if (want && ++missed < 3) next(); }); return el; };
    const load = () => { const p = player(); p.src = `${o.assets}/radio/${at.tracks[k][0]}.m4a`; tell(); if (want && o.on()) { const go = p.play(); if (go && go.catch) go.catch(() => { /* the browser wants a tap first: the next one starts it */ }); } };
    function next() { if (!at) return; k = (k + 1) % at.tracks.length; load(); }
    const api = {
      play() { want = true; const set = o.store.get('fbrace.radio', STATIONS[0].id); if (set !== (at ? at.id : 'off')) { api.tune(set); if (at) return undefined; } // changed in the settings meanwhile
        if (!at || !o.on()) return tell(); if (k < 0) { k = Math.floor(Math.random() * at.tracks.length); return load(); } const go = player().play(); if (go && go.catch) go.catch(() => {}); tell(); },
      pause() { want = false; if (el) el.pause(); },
      next,
      // a station by name, 'off', or (with nothing given) the next one along, with off after the last
      tune(id) { if (id === undefined) { const i = at ? STATIONS.indexOf(at) + 1 : 0; at = STATIONS[i] || null; } else at = find(id); o.store.set('fbrace.radio', at ? at.id : 'off'); k = -1; if (!at) { if (el) el.pause(); return tell(); } k = Math.floor(Math.random() * at.tracks.length); if (want) load(); else tell(); },
      get station() { return at; }, get track() { return at && k >= 0 ? at.tracks[k] : null; }, get playing() { return Boolean(el && !el.paused); } };
    return api; }
  window.FBRadio = { create, STATIONS };
})();
