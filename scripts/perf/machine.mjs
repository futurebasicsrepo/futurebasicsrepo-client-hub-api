// How fast is the machine the Studio is being timed on? The budgets (budgets.json) are milliseconds on an ordinary test machine, and the
// runners the checks get are not all the same: the same code has read 1.6x slower on one than on the next, for a whole run or for a minute of
// it. So a fixed drawing of our own, which has nothing of the Studio in it, is timed right before and right after every interaction, in a
// browser of its own at the same CPU slowdown and measured the same way. Where it takes longer than it does on an ordinary machine
// (budgets.json "_machine"), the interaction's limits grow by the same factor.
//   - never below 1: a fast machine does not tighten a budget
//   - never above MOST: past that nothing can be timed, and the check says so instead of excusing everything
//   - never from the Studio's own code: the drawing is below, in a separate browser, so slower Studio code cannot buy itself room
export const MOST = 2;

// the fixed drawing, one frame of it: scripting, an SVG laid out again, a canvas painted
// and whole layers moved, as the Studio's own frames are. Changing any of
// this changes what "_machine" means: measure it again (npm run perf -- --machine) and set both figures.
const PAGE = `<!doctype html><body style="margin:0"><canvas id="c" width="1180" height="820" style="position:absolute"></canvas><svg id="s" width="1180" height="820" style="position:absolute"></svg><div id="m"></div><script>
const c=document.getElementById('c'),x=c.getContext('2d'),s=document.getElementById('s');let n=0,sink=0;
const pic=document.createElement('canvas');pic.width=700;pic.height=520;const p=pic.getContext('2d');for(let i=0;i<160;i++){p.fillStyle='hsla('+(i*47%360)+',70%,50%,.8)';p.beginPath();p.arc(i*97%700,i*61%520,10+i%70,0,7);p.fill()}
const layers=[0,1,2].map(i=>{const e=document.createElement('canvas');e.width=1180;e.height=820;e.style.cssText='position:absolute;left:0;top:0;opacity:.6;will-change:transform';e.getContext('2d').drawImage(pic,60+i*200,40+i*100);document.getElementById('m').append(e);return e});
const one=()=>{n++;layers.forEach((e,i)=>{e.style.transform='rotate('+(n%30)/9+'deg) scale('+(1+(n%10+i)/60)+')'});const o=[];for(let i=0;i<700;i++)o.push({i,k:'k'+(i*7919%700),v:Math.sin(i+n)});o.sort((a,b)=>a.k<b.k?-1:1);sink+=JSON.parse(JSON.stringify(o)).length;
  let d='';for(let i=0;i<90;i++)d+='<path fill="none" stroke="#141416" stroke-width="2" d="M'+(i*7%1100)+' '+(i*13%800)+'C'+(200+n%9)+' '+(i*5)+' 600 '+(800-i*4)+' '+(1100-i*3)+' '+(i*11%800)+'"/>';s.innerHTML=d;sink+=s.lastChild.getBBox().width;
  x.fillStyle='#fff';x.fillRect(0,0,1180,820);for(let i=0;i<2;i++){x.save();x.translate(400+i*220,330+i*90);x.rotate((n%20)/60);x.globalAlpha=.9;x.drawImage(pic,-350,-260);x.restore()}};
window.__machine=async frames=>{const fr=()=>new Promise(r=>requestAnimationFrame(t=>r(t)));let last=await fr();const ts=[];for(let f=0;f<frames;f++){one();const t=await fr();ts.push(t-last);last=t}return{frames,avg:ts.reduce((a,b)=>a+b,0)/frames}};
</script>`;

// the clock: time() answers { main, frame } in ms, measured as studio-perf measures an interaction
export async function openMachine({ playwright, rate = 4, frames = 10 } = {}) {
  const b = await playwright.chromium.launch(), p = await (await b.newContext({ viewport: { width: 1180, height: 820 } })).newPage();
  await p.setContent(PAGE); const cdp = await p.context().newCDPSession(p); await cdp.send('Performance.enable');
  const busy = async () => ((await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'TaskDuration')?.value || 0) * 1000;
  await p.evaluate(() => window.__machine(20)); // the first frames compile the script and fill the caches: not timed
  // slowed only while it reads: a slowed browser spins even when it has nothing to do, and between readings that would take one of a
  // runner's two processors away from the Studio it is there to be fair to
  const slow = r => cdp.send('Emulation.setCPUThrottlingRate', { rate: r });
  const time = async () => { await slow(rate); try { const t0 = await busy(), r = await p.evaluate(n => window.__machine(n), frames), t1 = await busy(); return { main: (t1 - t0) / r.frames, frame: r.avg }; } finally { await slow(1); } };
  await time();
  return { time, close: () => b.close() };
}

// readings around an interaction -> how much slower than an ordinary machine: { main, frame }, 1 to MOST. A reading that is missing or not a
// number leaves the limit as it is written.
export function machineSpeed(readings, ordinary) {
  const of = k => { const v = readings.map(r => r?.[k]).filter(Number.isFinite), raw = v.length && ordinary?.[k] > 0 ? v.reduce((a, b) => a + b, 0) / v.length / ordinary[k] : 1; return { raw, k: Math.min(MOST, Math.max(1, raw)) }; };
  const m = of('main'), f = of('frame'); return { main: m.k, frame: f.k, tooSlow: m.raw > MOST || f.raw > MOST };
}

const middle = a => { const v = a.filter(Number.isFinite).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
// one line for the log: the clock beside the ordinary machine's, and how much of its written budgets the Studio used. The two
// should rise and fall together from one machine to the next ("_machine_about" has the figures they were set from).
export function machineLine(results, budgets) {
  const read = results.flatMap(r => r.machine || []), clock = k => middle(read.map(r => r?.[k])), used = k => middle(results.map(r => r[k] / budgets[r.group]?.[r.name]?.[k]));
  const n = v => v == null ? '?' : v.toFixed(1), pc = v => v == null ? '?' : `${Math.round(v * 100)}%`;
  return `the machine's clock: main ${n(clock('main'))}, frame ${n(clock('frame'))} (ordinary ${budgets._machine.main}, ${budgets._machine.frame}); the Studio used ${pc(used('main'))} of its main budgets as written and ${pc(used('frame'))} of its frame budgets`;
}

// what is over: the interaction's figures against its budget, grown by the machine's factor. main is the main thread, so it follows the main
// thread's factor; frame, release and once run to the painted frame, so they follow the frame's.
export function overBudget(result, budget, speed = { main: 1, frame: 1 }) {
  return Object.entries(budget || {}).flatMap(([k, v]) => {
    const f = k === 'main' ? speed.main : speed.frame, limit = Math.round(v * f * 10) / 10;
    if (result[k] == null || result[k] <= limit) return [];
    return [`${k} ${result[k]} > ${limit}${limit === v ? '' : ` (${v} on an ordinary machine, this one ${f.toFixed(2)}x slower)`}`];
  });
}
