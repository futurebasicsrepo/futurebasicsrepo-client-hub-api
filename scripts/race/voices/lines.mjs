// what the crew say (src/race/story.js), as voices.py wants it: { who: { a0-0: 'the first line of the first ask', …, d0: 'done', join: '…' } }     node lines.mjs > lines.json
import { readFileSync } from 'node:fs'; import vm from 'node:vm';
const w = {}; vm.runInNewContext(readFileSync(new URL('../../../src/race/story.js', import.meta.url), 'utf8'), { window: w });
console.log(JSON.stringify(Object.fromEntries(w.FBStory.CAST.map(p => [p.id, Object.fromEntries([...p.steps.flatMap((s, i) => [...s.ask.map((t, j) => [`a${i}-${j}`, t]), [`d${i}`, s.done]]), ['join', p.joins]])]))));
