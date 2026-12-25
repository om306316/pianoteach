"""Attach measured Audiveris notehead evidence without changing any musical event."""

from collections import Counter, defaultdict
from xml.etree import ElementTree


# Audiveris counts diatonic steps down from the middle line (B4 or D3).
MIDDLE_LINE = {"G_CLEF": 4 * 7 + 6, "F_CLEF": 3 * 7 + 1}


def _measures(sheet):
    for system in sheet.findall("page/system"):
        clefs = defaultdict(list)
        for clef in system.findall("sig/inters/clef"):
            clefs[clef.get("staff")].append(clef.get("shape"))
        symbols = system.findall("sig/inters/head")
        heads = {head.get("id"): head for head in symbols}
        if None in heads or len(heads) != len(symbols):
            continue
        chords = defaultdict(list)
        for link in system.findall("sig/relations/relation"):
            if link.get("target") in heads and link.find("containment") is not None:
                chords[link.get("source")].append(heads[link.get("target")])
        stacks = system.findall("stack")
        for part in system.findall("part"):
            bars = part.findall("measure")
            if len(bars) != len(stacks):
                continue
            staff = {str(i): s.get("id") for i, s in enumerate(part.findall("staff"), 1)}
            if not all(staff.values()) or len(set(staff.values())) != len(staff):
                continue
            for bar, stack in zip(bars, stacks):
                ids = bar.findtext("head-chords", "").split()
                key = ("P" + part.attrib["id"], bar.attrib["id"])
                yield key, (int(stack.attrib["left"]), staff, clefs, [h for c in ids for h in chords[c]])


def _match(bar, source, interline, size):
    left, staff, clefs, heads = source
    notes = [n for n in bar.findall("note") if n.find("pitch") is not None]
    if not notes or len(notes) != len(heads) or len(notes) > 512:
        return []
    width, height = size
    candidates = defaultdict(list)
    for head in heads:
        sid = head.get("staff")
        bounds = head.find("bounds")
        if (len(clefs[sid]) != 1 or clefs[sid][0] not in MIDDLE_LINE or bounds is None
                or not all(k in bounds.attrib for k in ("x", "y", "w", "h"))
                or "ctx-grade" not in head.attrib or "pitch" not in head.attrib):
            return []
        x, y, w, h = (int(bounds.attrib[k]) for k in ("x", "y", "w", "h"))
        grade = float(head.get("ctx-grade"))
        if not (0 <= grade <= 1 and 0 <= x < x + w <= width and 0 <= y < y + h <= height):
            return []
        step = MIDDLE_LINE[clefs[sid][0]] - float(head.get("pitch"))
        candidates[sid, step].append((x, head, (grade, x / width, y / height, w / width, h / height)))

    pairs = []
    used = set()
    for note in notes:
        sid = staff.get(note.findtext("staff", "1"))
        letter = note.findtext("pitch/step")
        octave = note.findtext("pitch/octave")
        if not sid or not letter or len(letter) != 1 or letter not in "CDEFGAB" or not octave or "default-x" not in note.attrib:
            return []
        step = int(octave) * 7 + "CDEFGAB".index(letter)
        # MusicXML default-x is in tenths of a staff space from the barline.
        # Allow rounding and slight barline skew, never choose the nearest of two.
        target = left + float(note.get("default-x")) * interline / 10
        matches = [(head, fields) for x, head, fields in candidates[sid, step] if abs(x - target) <= interline / 4]
        if len(matches) != 1 or matches[0][0] in used:
            return []
        head, fields = matches[0]
        used.add(head)
        pairs.append((note, fields))
    return pairs


def attach_noteheads(score, sheet, size):
    picture = sheet.find("picture")
    spacing = sheet.find("scale/interline")
    if picture is None or spacing is None or len(sheet.findall("page")) != 1:
        return
    interline = int(spacing.attrib["main"])
    if interline <= 0 or size != (int(picture.attrib["width"]), int(picture.attrib["height"])):
        return
    sources = {}
    for key, source in _measures(sheet):
        sources[key] = None if key in sources else source
    for part in score.findall("part"):
        bars = part.findall("measure")
        counts = Counter(bar.get("number") for bar in bars)
        for bar in bars:
            number = bar.get("number")
            source = sources.get((part.get("id"), number))
            if not source or counts[number] != 1:
                continue
            for note, fields in _match(bar, source, interline, size):
                notations = note.find("notations")
                if notations is None:
                    notations = ElementTree.Element("notations")
                    end = next((i for i, child in enumerate(note) if child.tag in ("lyric", "play", "listen")), len(note))
                    note.insert(end, notations)
                mark = ElementTree.SubElement(notations, "other-notation", type="single", **{"print-object": "no"})
                mark.text = "keyflow-head-v1 " + " ".join(f"{v:.8f}" for v in fields)
