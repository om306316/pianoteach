"""Offline reproduction of the reviewed right-hand MIDI editions (Mido 1.3.3)."""
import hashlib
import io
import json
from pathlib import Path

import mido


CONTENT = Path(__file__).resolve().parents[3] / "content"


def prepare(pin):
    song = pin["songId"]
    raw = (CONTENT / "sources" / "raw" / pin["original"]).read_bytes()
    if len(raw) != pin["bytes"] or hashlib.sha256(raw).hexdigest() != pin["sha256"]:
        raise ValueError(f"{song}: expected the reviewed original MIDI")
    midi = mido.MidiFile(file=io.BytesIO(raw))
    melody = midi.tracks[pin["track"] - 1]
    if pin["kind"] == "tagore-swaralipi":
        # Banerjee uses one quarter per matra. Group Dadra's six, not a default 4/4.
        if len(midi.tracks) != 1 or melody[2].type != "program_change" or melody[2].program != 73:
            raise ValueError(f"{song}: expected one track and the flute placeholder")
        melody[2].program = 0
        melody.insert(2, mido.MetaMessage("time_signature", numerator=6, denominator=4))
    elif pin["kind"] == "keynata-commons":
        # The guide differs from the backing MIDI by track 5, not by channel.
        midi.tracks = [midi.tracks[0], melody]
    else:
        raise ValueError(f"{song}: unreviewed source")
    melody.name = "Right Hand"
    out = io.BytesIO()
    midi.save(file=out)
    if hashlib.sha256(out.getvalue()).hexdigest() != pin["melodySha256"]:
        raise ValueError(f"{song}: regenerated MIDI differs from the reviewed edition")
    path = CONTENT / "arrangements" / song / f"{song}--melody.mid"
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(out.getvalue())


if __name__ == "__main__":
    for edition in json.loads((CONTENT / "sources" / "midi-melodies.json").read_text("utf-8"))["editions"]:
        prepare(edition)
