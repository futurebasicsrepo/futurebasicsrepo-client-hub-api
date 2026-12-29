// The Design Lab's daily safety limits (LAB_DAILY_*): how much AI work a day may start before it stops, so a mistake cannot run up a bill.
// They are shared by Future Basics' own work and the rooms on a paid 90 days. A room on a monthly plan (src/lab-plans.js) is outside the picture
// limits: its credits are its limit, and its pictures and CADs never use up anyone else's day. What a plan does not charge for (a drafted line
// plan, a graphic program, a change across a range, a market read) has a daily number of its own for each such room, and the Free rooms share
// one more between them. All the pictures Free rooms make in a day stop at LAB_DAILY_FREE_CREDITS (src/lab-plans.js).
import { plansOn } from './lab-plans.js';
export const LIMITS = { // the number a day when nothing is set (a negative number: no limit), and what the message calls it
  LAB_DAILY_CONCEPTS: [30, 'concepts'], LAB_DAILY_REDRAWS: [30, 'redrawn pictures'], LAB_DAILY_ART: [40, 'artworks'], LAB_DAILY_SAMPLES: [30, 'samples'], LAB_DAILY_STUDIO_AI: [60, 'studio AI edits'], LAB_DAILY_FLAT_AI: [60, 'AI drawings on flats'],
  LAB_DAILY_VIEWS: [80, 'views'], LAB_DAILY_WALKS: [6, 'walks'], LAB_DAILY_TRYON: [8, '3D try-ons'], LAB_DAILY_LASTS: [6, 'lasts from the 3D service'], LAB_DAILY_SHOE_DRAWINGS: [60, 'shoe drawings'],
  LAB_DAILY_PLANS: [10, 'drafted line plans'], LAB_DAILY_PROGRAMS: [12, 'graphic programs'], LAB_DAILY_RANGE: [40, 'range previews'], LAB_DAILY_MARKET: [4, 'market reads']
};
// a room on a plan, a day: [on Free, on a paid plan]
export const ROOM_DAY = { LAB_DAILY_PLANS: [1, 5], LAB_DAILY_PROGRAMS: [1, 5], LAB_DAILY_RANGE: [5, 20], LAB_DAILY_MARKET: [1, 4] };
export const FREE_ROOMS_DAY = { LAB_DAILY_PLANS: 10, LAB_DAILY_PROGRAMS: 12, LAB_DAILY_RANGE: 40, LAB_DAILY_MARKET: 8 }; // every Free room together

export const limitOf = (name, env = process.env) => { const raw = env[name], v = raw == null || raw === '' ? NaN : Number(raw); return Number.isFinite(v) ? v : LIMITS[name][0]; };

// SQL, true for a row that counts against the shared limits: ours, or a room's that is not on a plan. `col` is the row's client id
export const counted = (col, env = process.env) => (!plansOn(env) ? 'true' : `(${col} is null or exists(select 1 from lab_access la where la.client_id=${col} and la.status='active' and (la.ends_at is null or la.ends_at > now())) or exists(select 1 from clients lc where lc.id=${col} and lc.lab_free))`);

// SQL, true for a row of a room on Free (no paid period, no live plan)
export const onFreePlan = col => `(${col} is not null and not (${counted(col, { LAB_PLANS: 'on' })}) and not exists(select 1 from lab_subscriptions ls where ls.client_id=${col} and ls.status in ('active','trialing')))`;

// staff are told which setting raises it; a client is told when to come back
export const limitSays = (name, cap, { staff = true, more = '' } = {}) => (staff ? `The daily limit of ${cap} ${LIMITS[name][1]} is reached. Raise ${name}${more ? `, ${more}` : ''}.` : `The Design Lab has made all the ${LIMITS[name][1]} it can for today. Try again tomorrow, or message Future Basics if it cannot wait.`);

export function createLabLimits({ env = process.env, lab = null } = {}) {
  const room = req => lab?.scope?.(req) || null, onPlan = req => Boolean(room(req) && req.lab?.access?.credits), onFree = req => onPlan(req) && req.lab.access.plan === 'free';
  // a picture limit → null when `n` more fit with `used` made (a number, or a function that counts them), else what to tell whoever asked
  async function picture(req, name, used, { n = 1, more = '' } = {}) {
    if (onPlan(req)) return null; const cap = limitOf(name, env); if (cap < 0) return null;
    return Number(typeof used === 'function' ? await used() : used) + n <= cap ? null : limitSays(name, cap, { staff: !room(req), more });
  }
  // the same, counted in memory by the day (UTC), for work that leaves no row to count
  function tally(name) {
    const m = new Map(), key = who => `${new Date().toISOString().slice(0, 10)}|${who}`, get = who => m.get(key(who)) || 0;
    const add = (who, n) => { const day = key(''); for (const k of m.keys()) if (!k.startsWith(day)) m.delete(k); m.set(key(who), get(who) + n); };
    return {
      over: (req, n = 1, o = {}) => picture(req, name, () => get('all'), { n, ...o }),
      left: req => { const cap = limitOf(name, env); return onPlan(req) || cap < 0 ? null : Math.max(0, cap - get('all')); }, // null: no limit
      add: (req, n = 1) => { if (!onPlan(req)) add('all', n); },
      // work a plan does not charge for
      wordsOver: (req, o = {}) => words(req, name, { all: () => get('all'), room: () => get(room(req)), free: () => get('free') }, o),
      wordsAdd: req => { if (!onPlan(req)) return add('all', 1); add(room(req), 1); if (onFree(req)) add('free', 1); }
    };
  }
  // work a plan does not charge for. `used` counts what the shared limit has, what this room has, and what the Free rooms have between them
  async function words(req, name, used, { more = '' } = {}) {
    if (!onPlan(req)) return picture(req, name, used.all, { more });
    const free = onFree(req), cap = ROOM_DAY[name][free ? 0 : 1], what = LIMITS[name][1];
    if (Number(await used.room()) >= cap) return `Your room has had its ${cap === 1 ? what.replace(/s$/, '') : `${cap} ${what}`} for today. ${free ? 'It can have more tomorrow, or on a paid plan.' : 'It can have more tomorrow.'}`;
    if (free && Number(await used.free()) >= FREE_ROOMS_DAY[name]) return `Today's ${what} on the Free plan are used up. Try again tomorrow, or open a paid plan.`;
    return null;
  }
  return { onPlan, onFree, room, picture, words, tally, cap: name => limitOf(name, env) };
}
