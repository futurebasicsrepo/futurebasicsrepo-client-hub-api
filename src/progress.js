// What a long request is doing right now, so the page waiting on it can say so.
//
// A few requests wait on the assistant for seconds to a minute (the first open of an uploaded piece's flats, a customs classification).
// The request itself is unchanged: it still answers when it is done. Beside it, the route notes each step it reaches here, and the page
// asks "what are you on?" once a second or so and shows the answer (src/wait.js). The steps are the real ones, in the order they happen,
// not a timer's guess.
//
// Kept in memory on the one machine that is doing the work: a note is only useful while its request is running, and is dropped when the
// request ends (or after ttlMs, should a request die without ending). Nothing here is saved or holds anyone's data: a key and a few words.
export function createProgress({ ttlMs = 10 * 60 * 1000, now = Date.now } = {}) {
  const jobs = new Map();
  const sweep = () => { const t = now(); for (const [k, j] of jobs) if (t - j.at > ttlMs) jobs.delete(k); };
  return {
    // a request starts work on `key` (two may share one piece of work: the note stays until the last of them ends)
    begin(key, label) { sweep(); const j = jobs.get(key); if (j) { j.holders += 1; return; } jobs.set(key, { label: String(label || ''), step: 1, startedAt: now(), at: now(), holders: 1 }); },
    // the work reached its next step
    step(key, label) { const j = jobs.get(key); if (!j) return; const l = String(label || ''); if (l === j.label) return; j.label = l; j.step += 1; j.at = now(); },
    end(key) { const j = jobs.get(key); if (!j) return; j.holders -= 1; if (j.holders <= 0) jobs.delete(key); },
    // what the page is told: nothing running, or the step and how long the work has been going
    read(key) { sweep(); const j = jobs.get(key); return j ? { working: true, label: j.label, step: j.step, seconds: Math.max(0, Math.round((now() - j.startedAt) / 1000)) } : { working: false }; },
    // run fn with a note-taker for `key`; the note is dropped however fn ends
    async during(key, label, fn) { this.begin(key, label); try { return await fn(l => this.step(key, l)); } finally { this.end(key); } },
    _size: () => jobs.size,
  };
}
