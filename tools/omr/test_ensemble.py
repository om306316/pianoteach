"""Measure-level fusion of independent readings, using small synthetic Audiveris-like exports."""

import unittest
from xml.etree import ElementTree

import ensemble


def note(step, octave, duration, kind="quarter", dots=0, chord=False, voice=1):
    return (f"<note>{'<chord/>' if chord else ''}<pitch><step>{step}</step><octave>{octave}</octave></pitch>"
            f"<duration>{duration}</duration><voice>{voice}</voice><type>{kind}</type>{'<dot/>' * dots}</note>")


def score(parts, divisions=2, time="<time><beats>2</beats><beat-type>4</beat-type></time>"):
    """parts: {id: (clef or None, [measure contents...])}; the first measure may be a pickup."""
    body = []
    for pid, (clef, measures) in parts.items():
        bars = []
        for i, content in enumerate(measures):
            attributes = ""
            if i == 0:
                attributes = (f"<attributes><divisions>{divisions}</divisions>{time}"
                              f"{clef or ''}</attributes>")
            implicit = ' implicit="yes"' if content.startswith("PICKUP") else ""
            bars.append(f'<measure number="{i}"{implicit}>{attributes}{content.removeprefix("PICKUP")}</measure>')
        body.append(f'<part id="{pid}">{"".join(bars)}</part>')
    return ElementTree.fromstring(f"<score-partwise>{''.join(body)}</score-partwise>")


G = "<clef><sign>G</sign><line>2</line></clef>"
F = "<clef><sign>F</sign><line>4</line></clef>"


def rows(root):
    out = []
    for part in root.findall("part"):
        divisions = int(root.find(".//divisions").text)
        for m in part.findall("measure"):
            out.append((part.get("id"), m.get("number"), [
                (n.findtext("pitch/step") + n.findtext("pitch/octave"), int(n.findtext("duration")) / divisions)
                for n in m.findall("note")]))
    return out


class EnsembleTest(unittest.TestCase):
    def test_clefless_staff_is_taken_from_a_reading_that_recognized_its_clef(self):
        primary = score({"P1": (G, ["PICKUP" + note("F", 5, 1, "eighth"), note("B", 5, 4, "half")]),
                         "P2": (None, ["PICKUP", note("A", 5, 4, "half")])})
        other = score({"P1": (G, ["PICKUP" + note("F", 5, 1, "eighth"), note("B", 5, 4, "half")]),
                       "P2": (F, ["PICKUP", note("B", 3, 4, "half")])},
                      time="<time><beats>6</beats><beat-type>8</beat-type></time>")
        root, details = ensemble.fuse([primary, other])
        self.assertEqual([{"part": "P2", "reading": 1, "reason": "missing clef"}], details["parts"])
        self.assertEqual(("P2", "1", [("B3", 2.0)]), rows(root)[3])
        self.assertEqual(("P1", "1", [("B5", 2.0)]), rows(root)[1])
        # The time signature stays the primary's, not the alternative's misreading.
        self.assertEqual(["2", "2"], [t.findtext("beats") for t in root.iter("time")])
        self.assertEqual("F", root.find("part[@id='P2']//clef/sign").text)

    def test_unfilled_bar_takes_the_most_complete_filled_alternative_but_never_fewer_symbols(self):
        dotted = note("G", 4, 3, dots=1) + note("A", 4, 1, "eighth")     # 1.5 + 0.5 = 2 quarters
        missed_flag = note("G", 4, 3, dots=1) + note("A", 4, 2)          # flag missed: 2.5
        both_missed = note("G", 4, 2) + note("A", 4, 2)                  # dot and flag missed: fills by chance
        primary = score({"P1": (G, [missed_flag, missed_flag, dotted])})
        lucky = score({"P1": (G, [both_missed, both_missed, both_missed])})
        better = score({"P1": (G, [note("G", 4, 6, dots=1) + note("A", 4, 2, "eighth"),
                                   note("G", 4, 6, dots=1) + note("A", 4, 4), note("G", 4, 8, "half")])},
                       divisions=4)
        root, details = ensemble.fuse([primary, lucky, better])
        self.assertEqual([{"part": "P1", "measure": "0", "reading": 2}], details["replaced"])
        self.assertEqual([("G4", 1.5), ("A4", 0.5)], rows(root)[0][2])
        # No alternative with at least the primary's evidence fills bar 1, so it stays as recognized.
        self.assertEqual([("G4", 1.5), ("A4", 1.0)], rows(root)[1][2])
        self.assertEqual([("G4", 1.5), ("A4", 0.5)], rows(root)[2][2])
        self.assertEqual("4", root.find(".//divisions").text)

    def test_unfilled_pickup_incomparable_structure_and_filled_bars_are_left_alone(self):
        primary = score({"P1": (G, ["PICKUP" + note("C", 4, 1, "eighth"), note("G", 4, 4, "half")])})
        alternative = score({"P1": (G, ["PICKUP" + note("C", 4, 2), note("A", 4, 4, "half")])})
        root, details = ensemble.fuse([primary, alternative])
        self.assertIs(primary, root)
        self.assertFalse(ensemble.needs_alternatives(primary))
        extra = score({"P1": (G, [note("G", 4, 2), note("G", 4, 4, "half"), note("G", 4, 4, "half")])})
        root, details = ensemble.fuse([score({"P1": (G, [note("G", 4, 2), note("G", 4, 4, "half")])}), extra])
        self.assertEqual(0, details["comparable"])

    def test_missing_meter_uses_a_clear_majority_and_otherwise_changes_nothing(self):
        bar = note("G", 4, 4, "half")
        long = note("G", 4, 6, "half", dots=1)
        primary = score({"P1": (G, [long, bar, bar, bar])}, time="")
        self.assertTrue(ensemble.needs_alternatives(primary))
        alternative = score({"P1": (G, [note("G", 4, 3, dots=1) + note("A", 4, 1, "eighth"), bar, bar, bar])},
                            time="")
        root, details = ensemble.fuse([primary, alternative])
        self.assertEqual(("consensus of uniform measures", "2"), (details["reason"], details["barLength"]))
        self.assertEqual([("G4", 1.5), ("A4", 0.5)], rows(root)[0][2])
        self.assertIsNone(root.find(".//time"))
        split = score({"P1": (G, [long, bar, long, bar])}, time="")
        root, details = ensemble.fuse([split, split])
        self.assertEqual("no clear consensus on bar length", details["reason"])
        self.assertIs(split, root)


if __name__ == "__main__":
    unittest.main()
