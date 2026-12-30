# the narrator: Kokoro 82M (Apache 2.0), the open voice the game's people use (scripts/race/voices). python vo.py <kokoro.onnx> <voices.bin>
import os, sys, soundfile as sf
from kokoro_onnx import Kokoro
k = Kokoro(*sys.argv[1:3]); os.makedirs('vo', exist_ok=True)
# the first line is spelt in sounds: said the American way, "cities" is heard as "thirty"
for i, t, speed, spelt in [(1, 'sˈɛvən, sˈɪtiːz.', .85, True), (2, 'One circuit.', .8, False), (3, 'They said these streets... were not built for this.', .86, False), (4, 'They were wrong.', .78, False), (5, "Don't blink.", .82, False)]:
    a, r = k.create(t, voice='am_onyx', speed=speed, lang='en-us', is_phonemes=spelt); sf.write(f'vo/am_onyx-{i}.wav', a, r)
