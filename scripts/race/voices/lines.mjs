// what the crew say (src/race/story.js, and when they ring up, src/race/missions.js), as voices.py wants it: { who: { a0-0: 'the first line of the first ask', …, d0: 'done', join: '…' } }     node lines.mjs > lines.json
import { readFileSync } from 'node:fs'; import vm from 'node:vm';
const w = {}; for (const f of ['story', 'missions']) vm.runInNewContext(readFileSync(new URL(`../../../src/race/${f}.js`, import.meta.url), 'utf8'), { window: w });
const rings = who => w.FBMissions.LIST.filter(m => m.from === who).flatMap(m => [...m.call.map((t, k) => [`m-${m.id}-c${k}`, t]), ...m.stages.flatMap((s, i) => (s.say ? [[`m-${m.id}-s${i}`, s.say]] : [])), ...['done', 'late', 'broke', 'lost', 'beaten'].flatMap(k => (m[k] ? [[`m-${m.id}-${k}`, m[k]]] : []))]);
const met = p => Object.fromEntries([...p.steps.flatMap((s, i) => [...s.ask.map((t, j) => [`a${i}-${j}`, t]), [`d${i}`, s.done]]), ['join', p.joins]]);
const out = {}; for (const p of w.FBStory.CAST) { out[p.id] = met(p); const calls = Object.fromEntries(rings(p.id)); if (Object.keys(calls).length) out['ring-' + p.id] = calls; }
console.log(JSON.stringify(out));
