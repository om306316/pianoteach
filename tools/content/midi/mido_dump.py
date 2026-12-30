"""Independent Mido reading of a Standard MIDI File for KeyFlow's host-side cross-check.

KeyFlow converts MIDI only with its TypeScript parser (src/music/midi.ts). This script reads the
same bytes with Mido and prints the raw tick-level events as JSON, using the field names of
KeyFlow's MidiSource evidence so both readings can be compared exactly. It runs on a content
workstation only and is never shipped with the app or needed for on-device imports.

Usage: python tools/content/midi/mido_dump.py FILE.mid
"""
import hashlib
import io
import json
import platform
import sys
from collections import deque
from importlib import metadata

import mido

SCHEMA_VERSION = 1
MAJOR = {-7: 'Cb', -6: 'Gb', -5: 'Db', -4: 'Ab', -3: 'Eb', -2: 'Bb', -1: 'F', 0: 'C',
         1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#'}
MINOR = {-7: 'Abm', -6: 'Ebm', -5: 'Bbm', -4: 'Fm', -3: 'Cm', -2: 'Gm', -1: 'Dm', 0: 'Am',
         1: 'Em', 2: 'Bm', 3: 'F#m', 4: 'C#m', 5: 'G#m', 6: 'D#m', 7: 'A#m'}
KEY_FIFTHS = {name: (fifths, 'major') for fifths, name in MAJOR.items()}
KEY_FIFTHS.update({name: (fifths, 'minor') for fifths, name in MINOR.items()})

# ECMAScript String.prototype.trim() whitespace, so labels match KeyFlow's reader.
JS_SPACE = ('\t\n\v\f\r \xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008'
            '\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff')


def raw_text(text):
    # Mido decodes meta text as Latin-1, which maps every byte, so this restores the bytes.
    return text.encode('latin-1')


def decoded(raw):
    try:
        return raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        return raw.decode('latin-1')


def label(raw):
    return decoded(raw[:512]).replace('\0', '').strip(JS_SPACE)


def seconds_at(points, ticks_per_beat):
    """Return a function from tick to seconds over (tick, microseconds per quarter) points."""
    starts = []
    elapsed = 0.0
    for i, (tick, tempo) in enumerate(points):
        if i:
            previous_tick, previous_tempo = points[i - 1]
            elapsed += mido.tick2second(tick - previous_tick, ticks_per_beat, previous_tempo)
        starts.append(elapsed)

    def at(tick):
        index = 0
        while index + 1 < len(points) and points[index + 1][0] <= tick:
            index += 1
        start_tick, tempo = points[index]
        return starts[index] + mido.tick2second(tick - start_tick, ticks_per_beat, tempo)
    return at


def by_tick(events):
    return sorted(events, key=lambda event: event['tick'])


def dump(data):
    mid = mido.MidiFile(file=io.BytesIO(data), clip=False)
    ppq = mid.ticks_per_beat
    tempos, meters, keys, markers = [], [], [], []
    programs, controls, bends = [], [], []
    program_events = []
    tracks, notes = [], []
    dropped = {'zeroLength': 0, 'unreleased': 0, 'unmatchedReleases': 0}

    for index, track in enumerate(mid.tracks):
        track_id = 't%d' % (index + 1)
        tick = 0
        name = None
        instrument = None
        channels = set()
        held = {}
        for msg in track:
            tick += msg.time
            if msg.is_meta:
                kind = msg.type
                if kind == 'track_name':
                    name = label(raw_text(msg.name)) or name
                elif kind == 'instrument_name':
                    instrument = label(raw_text(msg.name)) or None
                elif kind in ('marker', 'cue_marker'):
                    markers.append({'trackId': track_id, 'tick': tick, 'kind': 'marker' if kind == 'marker' else 'cue',
                                    'text': decoded(raw_text(msg.text))})
                elif kind == 'set_tempo':
                    tempos.append({'trackId': track_id, 'tick': tick, 'microsecondsPerQuarter': msg.tempo})
                elif kind == 'time_signature':
                    meters.append({'trackId': track_id, 'tick': tick, 'numerator': msg.numerator,
                                   'denominator': msg.denominator, 'clocksPerClick': msg.clocks_per_click,
                                   'thirtySecondsPerQuarter': msg.notated_32nd_notes_per_beat})
                elif kind == 'key_signature':
                    fifths, mode = KEY_FIFTHS[msg.key]
                    keys.append({'trackId': track_id, 'tick': tick, 'fifths': fifths, 'mode': mode})
                continue
            if msg.type == 'sysex':
                continue
            channels.add(msg.channel)
            if msg.type == 'note_on' and msg.velocity > 0:
                attack = {'trackId': track_id, 'channel': msg.channel, 'midiNote': msg.note,
                          'velocity': msg.velocity, 'startTick': tick}
                held.setdefault((msg.channel, msg.note), deque()).append(attack)
                program_events.append((tick, 'attack', attack))
            elif msg.type in ('note_on', 'note_off'):
                queue = held.get((msg.channel, msg.note))
                if not queue:
                    dropped['unmatchedReleases'] += 1
                    continue
                attack = queue.popleft()
                if not queue:
                    del held[(msg.channel, msg.note)]
                if tick > attack['startTick']:
                    attack['endTick'] = tick
                    attack['releaseVelocity'] = msg.velocity
                    notes.append(attack)
                else:
                    dropped['zeroLength'] += 1
            elif msg.type == 'control_change':
                controls.append({'trackId': track_id, 'tick': tick, 'channel': msg.channel,
                                 'controller': msg.control, 'value': msg.value})
            elif msg.type == 'program_change':
                change = {'trackId': track_id, 'tick': tick, 'channel': msg.channel, 'program': msg.program}
                programs.append(change)
                program_events.append((tick, 'change', change))
            elif msg.type == 'pitchwheel':
                bends.append({'trackId': track_id, 'tick': tick, 'channel': msg.channel, 'value': msg.pitch})
        dropped['unreleased'] += sum(len(queue) for queue in held.values())
        tracks.append({'id': track_id, 'name': name, 'instrument': instrument, 'endTick': tick,
                       'channels': sorted(channels)})

    # Channel programs are shared by all tracks: replay attacks and changes in tick order,
    # keeping file order (track, then event) at equal ticks.
    current = {}
    for _, kind, event in sorted(program_events, key=lambda item: item[0]):
        if kind == 'change':
            current[event['channel']] = event['program']
        else:
            event['program'] = current.get(event['channel'], 0)
            event['programExplicit'] = event['channel'] in current

    tempos = by_tick(tempos)
    points = []
    for event in tempos:
        if points and points[-1][0] == event['tick']:
            points[-1] = (event['tick'], event['microsecondsPerQuarter'])
        else:
            points.append((event['tick'], event['microsecondsPerQuarter']))
    if not points or points[0][0] != 0:
        points.insert(0, (0, 500000))
    at = seconds_at(points, ppq)
    for note in notes:
        note['startMs'] = at(note['startTick']) * 1000
        note['endMs'] = at(note['endTick']) * 1000
    order = {track['id']: i for i, track in enumerate(tracks)}
    notes.sort(key=lambda n: (order[n['trackId']], n['startTick'], n['endTick'], n['channel'], n['midiNote']))
    duration_ticks = max(track['endTick'] for track in tracks) if tracks else 0
    return {
        'schemaVersion': SCHEMA_VERSION,
        'tool': {'name': 'mido', 'version': metadata.version('mido'), 'python': platform.python_version()},
        'sha256': hashlib.sha256(data).hexdigest(),
        'bytes': len(data),
        'format': mid.type,
        'ticksPerQuarterNote': ppq,
        'trackCount': len(mid.tracks),
        'durationTicks': duration_ticks,
        'durationMs': at(duration_ticks) * 1000,
        'midoLengthMs': mid.length * 1000 if mid.type in (0, 1) else None,
        'tracks': tracks,
        'tempos': tempos,
        'timeSignatures': by_tick(meters),
        'keySignatures': by_tick(keys),
        'markers': by_tick(markers),
        'programChanges': by_tick(programs),
        'controlChanges': by_tick(controls),
        'pitchBends': by_tick(bends),
        'notes': notes,
        'dropped': dropped,
    }


def main(argv):
    if len(argv) != 2:
        sys.stderr.write('Usage: python mido_dump.py FILE.mid\n')
        return 64
    with open(argv[1], 'rb') as handle:
        data = handle.read()
    try:
        result = dump(data)
    except Exception as error:  # Report any reader failure as data, never a partial dump.
        sys.stderr.write('Mido could not read %s: %s: %s\n' % (argv[1], type(error).__name__, error))
        return 2
    sys.stdout.write(json.dumps(result, ensure_ascii=False))
    sys.stdout.write('\n')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
