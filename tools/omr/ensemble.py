"""Combine independent Audiveris readings of one page, part by part and measure by measure.

Every reading comes from the same submitted page with different, content-independent image
conditioning. Nothing here knows the expected music. Two internal checks decide:

* A part in which a staff has no recognized clef is unreliable throughout, because Audiveris then
  reads every notehead on that staff against a default treble clef. Such a part is taken from the
  first alternative reading that did recognize a clef on every staff of that part.
* Within a part, a measure whose voices do not fill the page's bar length is replaced by the same
  measure of the first other clef-complete reading whose voices all do. The bar length is the
  primary reading's printed meter or, when none was recognized, a clear majority of the lengths
  shared by all voices of a measure across readings. Pickups and other implicit measures are kept.

Notes, rests, backups and forwards are copied verbatim from one recognizer output; nothing is
moved, stretched or invented. Readings must agree on parts, staves and measure numbering. The
time signature always stays the primary reading's. A filled bar is not necessarily correct, so the
result remains a review draft.
"""

from collections import Counter, defaultdict
import copy
from fractions import Fraction
from math import lcm

MAX_DIVISIONS = 1 << 20
HEADER = ("print", "attributes", "barline")
SHORT = {"eighth", "16th", "32nd", "64th", "128th", "256th"}


def _local(tag):
    return tag.rsplit("}", 1)[-1]


def _children(element, name):
    return [child for child in element if _local(child.tag) == name]


def _parts(root):
    return _children(root, "part")


def _measures(part):
    return _children(part, "measure")


def _divisions(root):
    values = {d.text.strip() for d in root.iter() if _local(d.tag) == "divisions" and d.text}
    if len(values) != 1:
        return None
    value = values.pop()
    return int(value) if value.isdigit() and 0 < int(value) <= MAX_DIVISIONS else None


def _meters(root):
    found = []
    for time in root.iter():
        if _local(time.tag) != "time":
            continue
        beats, kind = time.findtext("{*}beats"), time.findtext("{*}beat-type")
        if not beats or not kind or not beats.isdigit() or not kind.isdigit() or int(kind) == 0:
            return None
        found.append(Fraction(4 * int(beats), int(kind)))
    return found


def _staves(part):
    return max([int(s.text) for s in part.iter() if _local(s.tag) == "staves" and (s.text or "").isdigit()] or [1])


def signature(root):
    """Parts, staves and measure count that must agree before readings can be combined.

    Measure numbers and pickup flags stay the primary reading's; implicit measures are never replaced.
    """
    return tuple((p.get("id"), _staves(p), len(_measures(p))) for p in _parts(root))


def has_clefs(part):
    """True when the opening attributes name a clef for every staff of the part."""
    measures = _measures(part)
    if not measures:
        return False
    found = set()
    for attributes in _children(measures[0], "attributes"):
        for clef in _children(attributes, "clef"):
            found.add(clef.get("number", "1"))
    return found >= {str(n) for n in range(1, _staves(part) + 1)}


def voice_spans(measure, divisions):
    """Set of total voice durations in quarter notes, or None for implicit/empty/unreadable bars."""
    if measure.get("implicit") == "yes":
        return None
    voices = defaultdict(int)
    for note in _children(measure, "note"):
        if any(_local(c.tag) in ("chord", "grace", "cue") for c in note):
            continue
        duration = (note.findtext("{*}duration") or "").strip()
        if not duration.isdigit():
            return None
        voices[(note.findtext("{*}staff") or "1", note.findtext("{*}voice") or "1")] += int(duration)
    return {Fraction(v, divisions) for v in voices.values()} or None


def evidence(measure):
    """Count of recognized notes, augmentation dots and flags or beams in a measure."""
    notes = _children(measure, "note")
    return (len(notes) + sum(len(_children(n, "dot")) for n in notes)
            + sum((n.findtext("{*}type") or "") in SHORT for n in notes))


def bar_length(readings):
    """Printed meter of the primary reading, else a clear majority of uniform measure lengths."""
    printed = _meters(readings[0]["root"])
    if printed is None or len(set(printed)) > 1:
        return None, "meter changes or unreadable time signature"
    if printed:
        return printed[0], "printed meter"
    votes = Counter()
    for reading in readings:
        for part in _parts(reading["root"]):
            for measure in _measures(part):
                spans = voice_spans(measure, reading["divisions"])
                if spans and len(spans) == 1:
                    votes[next(iter(spans))] += 1
    if not votes:
        return None, "no complete measure in any reading"
    ranked = votes.most_common(2) + [(None, 0)]
    (length, count), (_, runner_up) = ranked[:2]
    # Require a clear plurality: at least a third of all votes and twice the next length.
    if count < 3 or count * 3 < sum(votes.values()) or count < 2 * runner_up:
        return None, "no clear consensus on bar length"
    return length, "consensus of uniform measures"


def _rescale(root, factor):
    if factor != 1:
        for element in root.iter():
            if _local(element.tag) in ("divisions", "duration") and (element.text or "").strip().isdigit():
                element.text = str(int(element.text) * factor)


def _merge_measure(host, donor):
    """Host layout, attributes and barlines with the donor's notes, directions and voices."""
    merged = copy.deepcopy(host)
    for child in list(merged):
        if _local(child.tag) not in HEADER or (_local(child.tag) == "barline"
                                               and child.get("location", "right") == "right"):
            merged.remove(child)
    for child in donor:
        if _local(child.tag) not in HEADER:
            merged.append(copy.deepcopy(child))
    merged.extend(copy.deepcopy(b) for b in _children(host, "barline") if b.get("location", "right") == "right")
    return merged


def _sync_time(part, reference):
    """Keep the primary reading's time signatures, whatever another reading printed."""
    for measure, original in zip(_measures(part), _measures(reference)):
        for attributes in _children(measure, "attributes"):
            for time in _children(attributes, "time"):
                attributes.remove(time)
        times = [t for a in _children(original, "attributes") for t in _children(a, "time")]
        if not times:
            continue
        attributes = _children(measure, "attributes")
        if not attributes:
            attributes = [measure.makeelement("attributes", {})]
            measure.insert(0, attributes[0])
        position = next((i for i, c in enumerate(attributes[0]) if _local(c.tag) not in
                         ("footnote", "level", "divisions", "key")), len(attributes[0]))
        for time in reversed(times):
            attributes[0].insert(position, copy.deepcopy(time))


def needs_alternatives(root):
    """Whether the primary reading shows an internal defect that other readings could resolve."""
    if _local(root.tag) != "score-partwise" or not _parts(root):
        return False
    divisions = _divisions(root)
    printed = _meters(root)
    if divisions is None or printed is None or len(set(printed)) > 1:
        return False
    if not printed or not all(has_clefs(part) for part in _parts(root)):
        return True
    return any(spans is not None and spans != {printed[0]}
               for part in _parts(root) for spans in (voice_spans(m, divisions) for m in _measures(part)))


def fuse(readings):
    """Return (root, details). readings[0] is the primary parsed partwise root."""
    prepared = []
    for root in readings:
        divisions = _divisions(root) if _local(root.tag) == "score-partwise" else None
        prepared.append(divisions and _parts(root) and {"root": root, "divisions": divisions,
                                                        "signature": signature(root)})
    primary = prepared[0]
    details = {"readings": len(readings), "comparable": 0, "barLength": None, "parts": [], "replaced": []}
    if not primary:
        details["reason"] = "primary reading is not a single-division partwise score"
        return readings[0], details
    usable = [primary] + [r for r in prepared[1:] if r and r["signature"] == primary["signature"]]
    details["comparable"] = len(usable) - 1
    length, details["reason"] = bar_length(usable)
    if length is None or len(usable) == 1:
        return primary["root"], details
    details["barLength"] = str(length)

    plan = []
    for index, part in enumerate(_parts(primary["root"])):
        complete = [i for i, r in enumerate(usable) if has_clefs(_parts(r["root"])[index])]
        host = 0 if 0 in complete or not complete else complete[0]
        donors = [i for i in complete if i != host]
        measures = []
        for column, measure in enumerate(_measures(_parts(usable[host]["root"])[index])):
            spans = voice_spans(measure, usable[host]["divisions"])
            if spans is None or spans == {length}:
                continue
            # Recognizer errors here are mostly omitted dots, flags or heads: never trade recognized
            # symbols away for a bar that only adds up, and prefer the most complete alternative.
            floor = evidence(measure)
            fitting = [i for i in donors if voice_spans(
                _measures(_parts(usable[i]["root"])[index])[column], usable[i]["divisions"]) == {length}
                and evidence(_measures(_parts(usable[i]["root"])[index])[column]) >= floor]
            if fitting:
                donor = max(fitting, key=lambda i: (evidence(
                    _measures(_parts(usable[i]["root"])[index])[column]), -i))
                measures.append((column, donor))
        plan.append((host, measures))
    used = {h for h, _ in plan} | {d for _, ms in plan for _, d in ms}
    if used == {0}:
        return primary["root"], details
    common = lcm(*(usable[i]["divisions"] for i in used))
    if common > MAX_DIVISIONS:
        details["reason"] = "incompatible divisions"
        return primary["root"], details
    sources = {}
    for i in used:
        sources[i] = copy.deepcopy(usable[i]["root"])
        _rescale(sources[i], common // usable[i]["divisions"])
    result = sources[0] if 0 in used else copy.deepcopy(primary["root"])
    if 0 not in used:
        _rescale(result, common // primary["divisions"])
    for index, (host, measures) in enumerate(plan):
        target = _parts(result)[index]
        if host:
            replacement = copy.deepcopy(_parts(sources[host])[index])
            _sync_time(replacement, _parts(primary["root"])[index])
            position = list(result).index(target)
            result.remove(target)
            result.insert(position, replacement)
            target = replacement
            details["parts"].append({"part": target.get("id"), "reading": host, "reason": "missing clef"})
        bars = _measures(target)
        for column, donor in measures:
            merged = _merge_measure(bars[column], _measures(_parts(sources[donor])[index])[column])
            position = list(target).index(bars[column])
            target.remove(bars[column])
            target.insert(position, merged)
            details["replaced"].append({"part": target.get("id"), "measure": merged.get("number"),
                                        "reading": donor})
    return result, details
