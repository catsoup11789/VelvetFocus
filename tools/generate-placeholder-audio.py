"""Generate the original temporary loop used until project audio is supplied."""
import math
import random
import struct
import wave
from pathlib import Path

random.seed(4)
rate = 22050
seconds = 8
chords = [(130.81, 164.81, 196.00), (146.83, 174.61, 220.00),
          (110.00, 130.81, 164.81), (123.47, 146.83, 196.00)]
output = Path(__file__).resolve().parent.parent / "apps/web/public/audio/placeholder.wav"
output.parent.mkdir(parents=True, exist_ok=True)
with wave.open(str(output), "wb") as file:
    file.setnchannels(1)
    file.setsampwidth(2)
    file.setframerate(rate)
    for sample in range(rate * seconds):
        t = sample / rate
        chord = chords[int(t // 2)]
        envelope = min(1, (t % 2) * 3) * math.exp(-0.7 * (t % 2))
        notes = sum(math.sin(2 * math.pi * note * t) for note in chord) / 3
        beat_time = t % 0.5
        kick = math.sin(2 * math.pi * (55 * beat_time + 40 * (1 - math.exp(-20 * beat_time)) / 20)) * math.exp(-24 * beat_time)
        hat = (random.random() * 2 - 1) * math.exp(-100 * (t % 0.25))
        fade = min(1, t * 10, (seconds - t) * 10)
        value = (notes * envelope * 0.19 + kick * 0.13 + hat * 0.025) * fade
        file.writeframesraw(struct.pack("<h", int(max(-1, min(1, value)) * 32767)))
print(output)
