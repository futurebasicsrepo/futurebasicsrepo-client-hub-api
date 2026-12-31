# The voices in the skate run (docs/race.md, "What people say"). Everything the crew, the passers-by and the two bar keepers say is spoken by an open voice
# model on the machine this is run on (Qwen3-TTS, Apache 2.0): nobody's voice is copied and nothing is sent anywhere. Each of the twenty is first designed from
# a description (cast.json: who they are and how they talk, and a line to try it on, and how high a voice they should have), and then says everything after that one clip of their own, so a person
# sounds like the same person all through. One short file for each job, its lines one after another, and voices.json with where each begins and ends.
#   pip install qwen-tts faster-whisper praat-parselmouth;  needs ffmpeg;  the lines: node lines.mjs > lines.json
#   python voices.py design <work> [who…]                       a clip of each person                       (Qwen3-TTS-12Hz-1.7B-VoiceDesign)
#   python voices.py speak  <work> <lines.json> [who…]          every line, a file each; again for what check found wrong  (Qwen3-TTS-12Hz-1.7B-Base)
#   python voices.py check  <work> <lines.json>                 listens to each and writes down what does not say its words (work/wrong.json)
#   python voices.py pack   <work> <lines.json> <out folder>    the files the game loads
import json, os, re, subprocess, sys, tempfile, time
import numpy as np
step, work, *rest = sys.argv[1:]; here = os.path.dirname(os.path.abspath(__file__)); load = lambda p: json.load(open(p, encoding='utf-8')); cast = load(os.path.join(here, 'cast.json')); N = int(os.environ.get('N', '2')); RATE = 24000
plain = lambda t: re.sub(r'\s+', ' ', re.sub(r"[^a-z0-9' ]", ' ', t.replace('’', "'").lower())).strip()

def jobs(story):   # { file: (person, [(key, line), …]) }
    say, crowd = load(story), load(os.path.join(here, 'crowd-lines.json')); out = {}
    for w, lines in say.items(): out[w if w.startswith('ring-') else 'crew-' + w] = (w.replace('ring-', ''), list(lines.items()))        # face to face, and when they ring up (missions.js)
    for w, p in crowd.items(): out[w if w.startswith('bar-') else 'walk-' + w] = (w.replace('bar-', ''), [(f'{k}{i}', t) for k in p for i, t in enumerate(p[k])])   # on the street, and behind the bars
    return out
at = lambda job, key: os.path.join(work, job, key + '.wav')
def model(name):
    import torch; from qwen_tts import Qwen3TTSModel
    from huggingface_hub import snapshot_download; name = 'Qwen/Qwen3-TTS-12Hz-1.7B-' + name
    try: name = snapshot_download(name, local_files_only=True)   # fetched already
    except Exception: name = snapshot_download(name)
    torch.set_num_threads(N); return torch, Qwen3TTSModel.from_pretrained(name, device_map='cpu', dtype=torch.bfloat16)

def pitch(f):
    import parselmouth; p = parselmouth.Sound(f).to_pitch_ac(pitch_floor=65, pitch_ceiling=420, voicing_threshold=0.5, octave_cost=0.02).selected_array['frequency']; return float(np.median(p[p > 0])) if (p > 0).any() else 0

if step == 'design':   # the model does not always hear "a man of sixty": a voice is kept when it is pitched as that person would be, else it is tried again
    import soundfile as sf; torch, m = model('VoiceDesign'); os.makedirs(os.path.join(work, 'ref'), exist_ok=True)
    for w, (how, line, (low, high)) in cast.items():
        f, best = os.path.join(work, 'ref', w + '.wav'), None
        if rest and w not in rest or os.path.exists(f) and low <= pitch(f) <= high: continue
        for seed in range(7, 13):
            torch.manual_seed(seed); a, sr = m.generate_voice_design(text=line, instruct=how, language='English'); sf.write(f + '.try.wav', a[0], sr); hz = pitch(f + '.try.wav'); off = max(low - hz, hz - high, 0); print(w, seed, round(hz), 'Hz', round(len(a[0]) / sr, 1), 's', flush=True)
            if best is None or off < best: best = off; os.replace(f + '.try.wav', f)
            if not off: break
elif step == 'speak':
    import soundfile as sf; torch, m = model('Base'); wrong = load(os.path.join(work, 'wrong.json')) if os.path.exists(os.path.join(work, 'wrong.json')) else {}; todo = jobs(rest[0]); clip = {}
    for job, (who, lines) in todo.items():
        if rest[1:] and who not in rest[1:]: continue
        os.makedirs(os.path.join(work, job), exist_ok=True); lines = [(k, t) for k, t in lines if not os.path.exists(at(job, k)) or f'{job}/{k}' in wrong]; lines.sort(key=lambda q: len(q[1]))   # said four at a time, the short with the short
        for i in range(0, len(lines), 4):
            some = lines[i:i + 4]; t0 = time.time()
            if who not in clip: clip[who] = m.create_voice_clone_prompt(ref_audio=os.path.join(work, 'ref', who + '.wav'), ref_text=cast[who][1])
            torch.manual_seed(11 + 97 * max(wrong.get(f'{job}/{k}', 0) for k, _ in some)); out, sr = m.generate_voice_clone(text=[t.replace('’', "'") for _, t in some], language=['English'] * len(some), voice_clone_prompt=clip[who] * len(some), max_new_tokens=int(12.5 * (2.4 + 0.5 * max(len(t.split()) for _, t in some))))   # (twelve and a half to the second: one that will not stop is cut off, and said again)
            for (k, _), a in zip(some, out): sf.write(at(job, k), a, sr)
            print(job, [k for k, _ in some], round(sum(len(a) for a in out) / sr, 1), 's in', round(time.time() - t0), flush=True)
elif step == 'check':
    import soundfile as sf; from difflib import SequenceMatcher; from faster_whisper import WhisperModel; ear = WhisperModel('base.en', device='cpu', compute_type='int8', cpu_threads=N); f = os.path.join(work, 'wrong.json'); before = load(f) if os.path.exists(f) else {}; wrong = {}
    for job, (who, lines) in jobs(rest[0]).items():
        for key, text in lines:
            if not os.path.exists(at(job, key)): continue
            a, sr = sf.read(at(job, key)); secs = len(a) / sr; like = 0
            for hint in (text, None):   # told the words, it gets the names right but may take some as heard already; so what it finds wrong it listens to again, not told
                if like < 0.80: heard = ' '.join(s.text for s in ear.transcribe(at(job, key), language='en', beam_size=3, initial_prompt=hint)[0]); like = max(like, SequenceMatcher(None, plain(text), plain(heard)).ratio())
            n = len(plain(text).split())
            if like < 0.80 or secs > 1.6 + n * 0.62 or secs < 0.10 * n: wrong[f'{job}/{key}'] = before.get(f'{job}/{key}', 0) + 1; print(f'{job}/{key}', round(like, 2), round(secs, 1), 's |', text, '|', heard, flush=True)
    json.dump(wrong, open(f, 'w')); print(len(wrong), 'to say again')
elif step == 'pack':
    import soundfile as sf; out = rest[1]; os.makedirs(out, exist_ok=True); index = {}; total = 0
    for job, (who, lines) in jobs(rest[0]).items():
        t = 0.15; parts = [np.zeros(int(RATE * t), np.float32)]; index[job] = {}
        for key, text in lines:
            a, sr = sf.read(at(job, key), dtype='float32'); assert sr == RATE; loud = np.where(np.abs(a) > 0.012 * max(1e-6, np.abs(a).max()) / 0.86)[0]; a = a[max(0, loud[0] - 500):loud[-1] + 2200].copy(); a[-1200:] *= np.linspace(1, 0, 1200, dtype=np.float32); a[:200] *= np.linspace(0, 1, 200, dtype=np.float32)
            # one person is as loud as the next, by how loud the talking is and not by its one highest peak
            b = a[:len(a) // 480 * 480].reshape(-1, 480); r = np.sqrt((b ** 2).mean(1)); a *= 0.13 / max(1e-4, np.sqrt((r[r > r.max() * 0.15] ** 2).mean())); a = np.where(np.abs(a) > 0.6, np.sign(a) * (0.6 + 0.32 * np.tanh((np.abs(a) - 0.6) / 0.32)), a)
            n = len(a) / RATE; index[job][key] = [round(t, 3), round(n, 3), text]; parts += [a.astype(np.float32), np.zeros(int(RATE * 0.22), np.float32)]; t += n + int(RATE * 0.22) / RATE
        f = os.path.join(out, job + '.mp3')
        with tempfile.NamedTemporaryFile(suffix='.wav') as w: sf.write(w.name, np.concatenate(parts), RATE); subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', w.name, '-ac', '1', '-c:a', 'libmp3lame', '-abr', '1', '-b:a', '36k', '-ar', '24000', f], check=True)
        total += os.path.getsize(f); print(job, len(lines), 'lines', round(t, 1), 's', os.path.getsize(f) // 1024, 'KB', flush=True)
    json.dump(index, open(os.path.join(out, 'voices.json'), 'w', encoding='utf-8'), ensure_ascii=False); print(total // 1024, 'KB in all')
