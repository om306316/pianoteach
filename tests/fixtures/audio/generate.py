"""Rebuild the test WAVs from the hand-authored schedule, without the app or detector."""

import math
from pathlib import Path
import random
import struct
import wave


def render(line):
    name, rate, length, noise, *notes = line.split()
    rate, length, noise = int(rate), int(length), int(noise)
    rng = random.Random(724)
    pcm = [round(noise * (2 * rng.random() - 1)) for _ in range(rate * length // 1000)]
    for note in notes:
        midi, start, duration, gain = map(int, note.split(":"))
        hz = 440 * 2 ** ((midi - 69) / 12)
        first, size = rate * start // 1000, rate * duration // 1000
        for i in range(size):
            t = i / rate
            phase = math.tau * hz * t
            tone = (0.72 * math.sin(phase) + 0.20 * math.sin(2 * phase)
                    + 0.08 * math.sin(3 * phase))
            fade = min(1.0, t / 0.008, (size - 1 - i) / (rate * 0.012))
            pcm[first + i] += round(gain * fade * (0.6 + 0.4 * math.exp(-2 * t)) * tone)
    data = struct.pack(f"<{len(pcm)}h", *pcm)
    with wave.open(str(Path(__file__).with_name(name)), "wb") as output:
        output.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        output.writeframes(data)


if __name__ == "__main__":
    truth = Path(__file__).parent.parent / "expected" / "audio.txt"
    for row in truth.read_text(encoding="utf-8").splitlines():
        if row.strip() and not row.startswith("#"):
            render(row)
