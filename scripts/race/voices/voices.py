# The voices in the skate run (docs/race.md, "What people say"). Everything the crew and the passers-by say is spoken by an open voice model on the machine
# this is run on (Kokoro 82M, Apache 2.0): nobody's voice is copied and nothing is sent anywhere. One short file for each speaker, their lines one after
# another, and voices.json with where each begins and ends.
#   pip install kokoro-onnx soundfile;  python voices.py <kokoro-v1.0.onnx> <voices-v1.0.bin> <story lines.json> <out folder> [who…]     needs ffmpeg
import json, os, subprocess, sys, tempfile
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
model, voices, story, out, *only = sys.argv[1:]; here = os.path.dirname(os.path.abspath(__file__)); os.makedirs(out, exist_ok=True)
CREW = { 'nia': ('af_bella', 1.04), 'sal': ('am_onyx', 1.0), 'tasha': ('af_nova', 1.02), 'dre': ('am_fenrir', 1.04), 'mari': ('af_sarah', 1.02), 'june': ('af_sky', 1.0), 'wes': ('am_adam', 1.04), 'theo': ('am_michael', 1.04) }
say = json.load(open(story)); crowd = json.load(open(os.path.join(here, 'crowd-lines.json'))); jobs = {f'crew-{w}': (v, s, [(k, t) for k, t in say[w].items()]) for w, (v, s) in CREW.items()}
jobs |= {f'ring-{w}': (v, s, list(say[f'ring-{w}'].items())) for w, (v, s) in CREW.items() if f'ring-{w}' in say}   # and what they say when they ring up (missions.js), in a file of its own
for w, p in crowd.items(): jobs[w if w.startswith('bar-') else f'walk-{w}'] = (p['voice'], p['speed'], [(f'{k}{i}', t) for k in p if k not in ('voice', 'speed') for i, t in enumerate(p[k])])   # the people on the street, and behind the two bars
k = Kokoro(model, voices); RATE = 24000; index = {}
for who, (voice, speed, lines) in jobs.items():
    if only and who not in only: continue
    at = 0.15; parts = [np.zeros(int(RATE * at), np.float32)]; index[who] = {}
    for key, text in lines:
        a, rate = k.create(text.replace('’', "'"), voice=voice, speed=speed, lang='en-gb' if voice[0] == 'b' else 'en-us'); assert rate == RATE; loud = np.where(np.abs(a) > 0.012)[0]; a = a[max(0, loud[0] - 500):loud[-1] + 1800]; a = a / max(1e-6, np.abs(a).max()) * 0.86
        n = len(a) / RATE; index[who][key] = [round(at, 3), round(n, 3), text]; parts += [a.astype(np.float32), np.zeros(int(RATE * 0.22), np.float32)]; at += n + int(RATE * 0.22) / RATE
    with tempfile.NamedTemporaryFile(suffix='.wav') as t: sf.write(t.name, np.concatenate(parts), RATE); subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', t.name, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '40k', '-ar', '24000', os.path.join(out, who + '.mp3')], check=True)
    print(who, voice, len(lines), 'lines', round(at, 1), 's', os.path.getsize(os.path.join(out, who + '.mp3')) // 1024, 'KB', flush=True)
json.dump(index, open(os.path.join(out, ('part-' + only[0] if only else 'voices') + '.json'), 'w'), ensure_ascii=False)
