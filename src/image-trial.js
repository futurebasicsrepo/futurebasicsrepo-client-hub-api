// A new image model on trial, beside the one in use. While a trial is on, each picture the service really draws (a concept, a hero render,
// an on-model view, a colourway, a picture from the flats) is drawn a second time by the model on trial, from the same words and the same
// reference pictures, and the two are kept as a pair for the team to judge (src/lab-image-trial-routes.js, /lab/images/trial). The work
// itself is never touched: the pair is made after the real picture is back, in the background, and a failure is only written on the pair.
//   imageTrial({ state, keep, draw }) → { offer(o) }   offer is what src/check.js calls (setImageTrial)
//   state() → { on, model, left }      whether a trial is on, which model, and how many pairs it may still make
//   keep(pair) → kept                   the pair, to be stored; its pictures are JPEGs no larger than 1400 px
// Four pairs are made at a time at most: a picture that arrives while four are being drawn is not tried (the trial is a sample, not a mirror).
import sharp from 'sharp';
import { geminiImage, googleImageConfig } from './google-ai.js';

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
// both pictures are kept at the same size, so one is not judged sharper only because it was sent larger
export const trialJpeg = async b => sharp(b).rotate().flatten({ background: '#ffffff' }).resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();

export function imageTrial({ state, keep, draw = geminiImage, googleCfg = () => googleImageConfig(), log = console, flights = 4 } = {}) {
  let flying = 0;
  return {
    flying: () => flying,
    // → true when the pair is being made
    offer(o) {
      const s = state(); if (!s?.on || !s.model || !(s.left > 0) || flying >= flights || !o?.picture) return false;
      const g = googleCfg(); if (!g?.configured) return false;
      if (o.by === 'google' && o.byModel === s.model) return false; // the model on trial already drew it: nothing to put beside it
      flying++; s.took?.();
      (async () => {
        const t0 = Date.now(); let b = null, error = '';
        // no fallback model here: a picture another model drew would be judged as this one's
        try { b = await draw({ prompt: o.prompt, images: o.images || [], size: o.size, cfg: { ...g, model: s.model, fallbackModel: null } }); } catch (e) { error = clip(e?.message || 'The model returned no picture', 300); }
        const bMs = Date.now() - t0;
        await keep({ job: clip(o.job, 60) || 'Picture', kind: o.kind === 'words' ? 'words' : 'edit', prompt: clip(o.prompt, 1200), refs: (o.images || []).length, size: clip(o.size, 20),
          a: { by: o.by || '', model: clip(o.byModel, 80), ms: Number(o.ms) || 0, jpeg: await trialJpeg(o.picture) }, b: { model: s.model, ms: bMs, jpeg: b ? await trialJpeg(b) : null, error } });
      })().catch(e => log.warn?.({ err: e?.message }, 'image trial: the pair was not kept')).finally(() => { flying--; });
      return true;
    }
  };
}

// what the team picked, by job: { job, pairs, a, b, same, open, failed }
export function trialTally(rows) {
  const by = new Map();
  for (const r of rows) { const t = by.get(r.job) || { job: r.job, pairs: 0, a: 0, b: 0, same: 0, open: 0, failed: 0 }; t.pairs++; if (r.b_error || r.failed) t.failed++; else if (r.pick === 'a' || r.pick === 'b' || r.pick === 'same') t[r.pick]++; else t.open++; by.set(r.job, t); }
  return [...by.values()].sort((x, y) => y.pairs - x.pairs || x.job.localeCompare(y.job));
}
