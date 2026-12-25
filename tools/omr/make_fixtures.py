"""Rebuild the original binary import fixtures. No recognizer or reference data is used."""

from pathlib import Path
from struct import pack
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import fitz


ROOT = Path(__file__).resolve().parents[2] / "tests" / "fixtures"


def midi_files():
    def track(name, events):
        data = bytearray(b"\x00\xff\x03" + bytes([len(name)]) + name.encode("ascii"))
        previous = 0
        for tick, event in events:
            delta = tick - previous
            assert 0 <= delta < 16384
            if delta >= 128:
                data.append(128 | (delta >> 7))
            data.append(delta & 127)
            data.extend(bytes.fromhex(event))
            previous = tick
        data.extend(b"\x00\xff\x2f\x00")
        return b"MTrk" + pack(">I", len(data)) + data

    def write(name, *tracks):
        header = pack(">4sIHHH", b"MThd", 6, int(len(tracks) > 1), len(tracks), 480)
        (ROOT / "midi" / name).write_bytes(header + b"".join(tracks))

    common = [(0, "ff 58 04 04 02 18 08"), (0, "ff 51 03 09 27 c0")]
    melody = []
    for beat, pitch in enumerate([60, 62, 64, 67]):
        melody.extend([(beat * 480, f"90 {pitch:02x} 50"), ((beat + 1) * 480, f"80 {pitch:02x} 00")])
    write("validation.mid", track("KeyFlow MIDI Validation", common + melody))
    write("two-hands.mid",
          track("Crossing the Bar", common + [
              (0, "ff 59 02 00 00"), (1920, "ff 51 03 0b 71 b0"),
              (1920, "ff 58 04 03 02 18 08"), (1920, "ff 59 02 ff 01")]),
          track("Right hand", [
              (0, "c0 00"), (0, "90 40 50"), (0, "43 54"), (480, "40 00"), (480, "43 00"),
              (720, "90 45 48"), (1200, "80 45 00"), (1440, "90 48 4c"), (2400, "80 48 00"),
              (2400, "c0 01"), (2400, "90 4a 40"), (3360, "80 4a 00")]),
          track("Left hand", [
              (0, "c1 00"), (0, "b1 40 7f"), (0, "91 30 3c"), (1440, "81 30 00"),
              (1920, "b1 40 00"), (1920, "91 32 46"), (3360, "81 32 00")]))


def compressed_score():
    folder = ROOT / "musicxml"
    container = b"""<?xml version="1.0" encoding="UTF-8"?>
<container><rootfiles>
  <rootfile full-path="score/grand-staff.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>
</rootfiles></container>"""
    with ZipFile(folder / "grand-staff.mxl", "w") as archive:
        archive.writestr(ZipInfo("mimetype"), b"application/vnd.recordare.musicxml")
        archive.writestr(ZipInfo("META-INF/container.xml"), container, ZIP_DEFLATED)
        archive.writestr(ZipInfo("score/grand-staff.musicxml"),
                         (folder / "grand-staff.musicxml").read_bytes().replace(b"\r\n", b"\n"), ZIP_DEFLATED)


def treble(page, x, y):
    # Coordinates in staff spaces about B4. The spiral crosses the G line.
    def p(dx, dy):
        return fitz.Point(x + dx * 10, y + dy * 10)

    curl = page.new_shape()
    curl.draw_bezier(p(-.1, 1.65), p(-1.4, .8), p(.42, -.52), p(1, .91))
    curl.draw_bezier(p(1, .91), p(1.59, 2.72), p(-1.69, 2.6), p(-1.16, .4))
    curl.draw_bezier(p(-1.16, .4), p(-.94, -.94), p(1.1, -1.28), p(.3, -3.62))
    curl.finish(width=2.2, closePath=False)
    curl.draw_bezier(p(.3, -3.62), p(-.62, -3.1), p(-.26, -1.7), p(-.13, -.85))
    curl.draw_bezier(p(-.13, -.85), p(.03, .01), p(.33, 1.9), p(.37, 2.76))
    curl.draw_bezier(p(.37, 2.76), p(.49, 3.99), p(-.89, 3.89), p(-.72, 3.05))
    curl.finish(width=1.3, closePath=False)
    curl.draw_circle(p(-.49, 3.13), 2.6)
    curl.finish(fill=(0,), width=.5)
    curl.commit()


def bass(page, x, y):
    y -= 10  # F3 line
    curl = page.new_shape()
    curl.draw_bezier((x - 10, y), (x - 10, y - 12), (x + 8, y - 14), (x + 8, y - 1))
    curl.draw_bezier((x + 8, y - 1), (x + 8, y + 10), (x - 2, y + 16), (x - 12, y + 20))
    curl.draw_bezier((x - 12, y + 20), (x - 2, y + 13), (x + 3, y + 9), (x + 3, y - 1))
    curl.draw_bezier((x + 3, y - 1), (x + 3, y - 12), (x - 9, y - 10), (x - 9, y))
    curl.finish(fill=(0,), width=.5)
    curl.commit()
    page.draw_circle((x - 6.5, y), 3.6, fill=(0,), width=.5)
    for dy in (-5, 5):
        page.draw_circle((x + 13, y + dy), 1.6, fill=(0,), width=.5)


def four(page, x, y):
    page.draw_polyline([(x + 2, y - 9), (x - 6, y + 3), (x + 7, y + 3)], width=1.7)
    page.draw_line((x + 2, y - 9), (x + 2, y + 9), width=4)
    page.draw_line((x - 2, y + 9), (x + 6, y + 9), width=1.4)


def staff(page, y, clef):
    for offset in range(-20, 21, 10):
        page.draw_line((20, y + offset), (460, y + offset), width=.95)
    clef(page, 38, y)
    four(page, 64, y - 10)
    four(page, 64, y + 10)


def note(page, x, centers, side, beats):
    base, tip = (max(centers), min(centers)) if side == 1 else (min(centers), max(centers))
    page.draw_line((x + 5.8 * side, base), (x + 5.8 * side, tip - 35 * side), width=1.3)
    for cy in centers:
        page.draw_oval((x - 6.3, cy - 4.3, x + 6.3, cy + 4.3),
                       fill=(0,) if beats == 1 else (1,), width=1 if beats == 1 else 2.2,
                       morph=(fitz.Point(x, cy), fitz.Matrix(21)))
        if beats == 3:
            page.draw_circle((x + 12, cy), 1.6, fill=(0,), width=.5)


def system(page, y, bars):
    staff(page, y, treble)
    for bar, notes in enumerate(bars):
        start = 80 + 190 * bar
        beat = 0
        for pitch, beats in notes:
            offset = "EFGABcdef".index(pitch) - 4
            x = start + 20 + beat * 47
            cy = y - offset * 5
            side = 1 if offset < 0 else -1
            note(page, x, [cy], side, beats)
            beat += beats
        assert beat == 4
        page.draw_line((start + 190, y - 20), (start + 190, y + 20), width=1.5)


def piano_score():
    with fitz.open() as score:
        page = score.new_page(width=480, height=260)
        upper, lower = 76, 184
        staff(page, upper, treble)
        staff(page, lower, bass)
        for x in (20, 270, 460):
            page.draw_line((x, upper - 20), (x, lower + 20), width=1.5)
        for side in (-1, 1):
            page.draw_bezier((18, 130 + side * 74), (4, 130 + side * 60),
                             (24, 130 + side * 15), (9, 130), width=2.7)

        note(page, 100, [upper + 20, upper + 10], 1, 1)
        note(page, 147, [upper + 5], 1, 1)
        note(page, 194, [upper], -1, 2)
        note(page, 100, [lower + 5], 1, 3)
        note(page, 241, [lower + 20], 1, 1)

        # A written sharp before F4, rather than an inferred key signature.
        for x in (282, 287):
            page.draw_line((x, upper + 1), (x, upper + 29), width=1.2)
        for y in (upper + 10, upper + 20):
            page.draw_line((279, y + 1.6), (290, y - 1.6), width=3.2)
        note(page, 301, [upper + 15], 1, 1)
        note(page, 348, [upper + 5], 1, 1)
        note(page, 395, [upper + 10], 1, 2)
        note(page, 301, [lower], -1, 2)
        page.draw_rect((389, lower - 5, 401, lower), fill=(0,), width=.5)
        score.save(ROOT / "pdf" / "piano.pdf", deflate=True, clean=True, no_new_id=True)


def printed_scores():
    systems = [
        [[("G", 1), ("A", 1), ("c", 1), ("B", 1)], [("d", 2), ("c", 1), ("A", 1)]],
        [[("F", 1), ("G", 1), ("B", 1), ("d", 1)], [("c", 2), ("G", 2)]],
        [[("e", 1), ("c", 1), ("B", 1), ("d", 1)], [("A", 2), ("F", 1), ("G", 1)]],
        [[("B", 1), ("G", 1), ("A", 1), ("F", 1)], [("G", 2), ("E", 2)]],
    ]
    with fitz.open() as score, fitz.open() as reduced:
        for i in range(2):
            page = score.new_page(width=480, height=260)
            system(page, 76, systems[2 * i])
            system(page, 184, systems[2 * i + 1])
            scan = page.get_pixmap(dpi=54, colorspace=fitz.csGRAY, alpha=False)
            raster = reduced.new_page(width=480, height=260)
            raster.insert_image(raster.rect, pixmap=scan)
        for document, name in [(score, "clean"), (reduced, "low-res")]:
            document.save(ROOT / "pdf" / f"{name}.pdf", deflate=True, clean=True, no_new_id=True)


if __name__ == "__main__":
    for directory in ("midi", "musicxml", "pdf"):
        (ROOT / directory).mkdir(parents=True, exist_ok=True)
    midi_files()
    compressed_score()
    printed_scores()
    piano_score()
