import hashlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import mido

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE))
import mido_dump  # noqa: E402


def build(*tracks, ppq=480):
    mid = mido.MidiFile(type=1 if len(tracks) > 1 else 0, ticks_per_beat=ppq)
    for messages in tracks:
        mid.tracks.append(mido.MidiTrack(messages))
    out = io.BytesIO()
    mid.save(file=out)
    return out.getvalue()


M = mido.Message
Meta = mido.MetaMessage

RIGHT = [
    Meta('track_name', name='Right Hand'),
    Meta('set_tempo', tempo=500000),
    Meta('time_signature', numerator=3, denominator=4),
    Meta('key_signature', key='Bb'),
    M('note_on', note=60, velocity=80, time=0),
    M('note_on', note=60, velocity=70, time=240),
    M('note_off', note=60, velocity=10, time=240),
    M('note_on', note=60, velocity=0, time=480),
    M('note_on', note=62, velocity=50, time=0),
    M('note_off', note=62, time=0),
    M('note_off', note=64, time=0),
    Meta('set_tempo', tempo=250000),
    M('note_on', note=67, velocity=90, time=480),
    M('note_off', note=67, time=480),
    M('note_on', note=72, velocity=40, time=0),
]
LEFT = [
    Meta('track_name', name='Left Hand'),
    M('program_change', channel=0, program=19),
    M('program_change', channel=1, program=5),
    M('note_on', channel=1, note=48, velocity=60),
    M('control_change', channel=1, control=64, value=127),
    M('pitchwheel', channel=1, pitch=-100),
    M('note_off', channel=1, note=48, time=960),
]


class DumpTest(unittest.TestCase):
    def setUp(self):
        self.result = mido_dump.dump(build(RIGHT, LEFT))

    def note(self, track, pitch, start):
        return next(n for n in self.result['notes']
                    if n['trackId'] == track and n['midiNote'] == pitch and n['startTick'] == start)

    def test_pairs_releases_first_in_first_out_per_channel_and_pitch(self):
        first, second = self.note('t1', 60, 0), self.note('t1', 60, 240)
        self.assertEqual((first['endTick'], first['releaseVelocity']), (480, 10))
        self.assertEqual((second['endTick'], second['releaseVelocity']), (960, 0))
        self.assertEqual(self.result['dropped'], {'zeroLength': 0, 'unreleased': 1, 'unmatchedReleases': 1})
        self.assertEqual(self.note('t1', 62, 960)['endTick'], 960)
        self.assertEqual(len(self.result['notes']), 5)

    def test_resolves_programs_across_tracks_in_tick_then_file_order(self):
        self.assertEqual((self.note('t1', 60, 0)['program'], self.note('t1', 60, 0)['programExplicit']), (0, False))
        self.assertEqual((self.note('t1', 60, 240)['program'], self.note('t1', 60, 240)['programExplicit']), (19, True))
        self.assertEqual(self.note('t2', 48, 0)['program'], 5)

    def test_reports_tick_events_and_track_directory(self):
        r = self.result
        self.assertEqual([(e['tick'], e['microsecondsPerQuarter']) for e in r['tempos']], [(0, 500000), (960, 250000)])
        self.assertEqual(r['keySignatures'], [{'trackId': 't1', 'tick': 0, 'fifths': -2, 'mode': 'major'}])
        self.assertEqual(r['timeSignatures'][0]['denominator'], 4)
        self.assertEqual(r['pitchBends'], [{'trackId': 't2', 'tick': 0, 'channel': 1, 'value': -100}])
        self.assertEqual(r['controlChanges'][0]['controller'], 64)
        self.assertEqual([(t['name'], t['channels'], t['endTick']) for t in r['tracks']],
                         [('Right Hand', [0], 1920), ('Left Hand', [0, 1], 960)])
        self.assertEqual((r['format'], r['trackCount'], r['durationTicks']), (1, 2, 1920))

    def test_integrates_tempo_changes_like_mido_playback(self):
        self.assertAlmostEqual(self.note('t1', 67, 1440)['startMs'], 1250.0, places=9)
        self.assertAlmostEqual(self.note('t1', 67, 1440)['endMs'], 1500.0, places=9)
        self.assertAlmostEqual(self.result['durationMs'], 1500.0, places=9)
        self.assertAlmostEqual(self.result['midoLengthMs'], self.result['durationMs'], places=6)

    def test_key_table_matches_mido_encoding(self):
        for name, (fifths, mode) in mido_dump.KEY_FIFTHS.items():
            data = Meta('key_signature', key=name).bytes()[3:5]
            signed = data[0] - 256 if data[0] > 127 else data[0]
            self.assertEqual((signed, 'minor' if data[1] else 'major'), (fifths, mode), name)

    def test_labels_follow_utf8_then_latin1_and_js_trim(self):
        self.assertEqual(mido_dump.label('  Café\0 '.encode('utf-8')), 'Café')
        self.assertEqual(mido_dump.label(b'\xe9t\xe9'), 'été')


class RepositoryMidiTest(unittest.TestCase):
    def test_reads_locked_publisher_files(self):
        lock = json.loads((ROOT / 'content' / 'sources' / 'mutopia-lock.json').read_text(encoding='utf-8'))['pieces']
        for mutopia_id in ('78', '1888'):
            piece = lock[mutopia_id]
            path = ROOT / piece['file']
            if not path.exists():
                self.skipTest('%s is not checked out' % piece['file'])
            data = path.read_bytes()
            result = mido_dump.dump(data)
            self.assertEqual(result['sha256'], piece['sha256'])
            self.assertEqual(hashlib.sha256(data).hexdigest(), piece['sha256'])
            self.assertGreater(len(result['notes']), 0)
            self.assertTrue(all(n['endTick'] > n['startTick'] for n in result['notes']))
            self.assertAlmostEqual(result['midoLengthMs'], result['durationMs'], places=6)


class CommandLineTest(unittest.TestCase):
    def test_prints_json_or_fails_without_partial_output(self):
        script = str(HERE / 'mido_dump.py')
        with tempfile.TemporaryDirectory() as directory:
            good = Path(directory) / 'good.mid'
            good.write_bytes(build(RIGHT))
            bad = Path(directory) / 'bad.mid'
            bad.write_bytes(b'<!DOCTYPE html><title>Not found</title>')
            ok = subprocess.run([sys.executable, script, str(good)], capture_output=True, text=True, check=False)
            self.assertEqual(ok.returncode, 0, ok.stderr)
            self.assertEqual(json.loads(ok.stdout)['schemaVersion'], 1)
            failed = subprocess.run([sys.executable, script, str(bad)], capture_output=True, text=True, check=False)
            self.assertEqual(failed.returncode, 2)
            self.assertEqual(failed.stdout, '')
            self.assertIn('Mido could not read', failed.stderr)


if __name__ == '__main__':
    unittest.main()
