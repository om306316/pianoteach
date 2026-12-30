"""Loopback HTTP contract tests. The real recognizer is exercised by verify_print.py."""

from http.client import HTTPConnection
from io import BytesIO
import json
from pathlib import Path
import secrets
import shutil
import sys
import threading
import unittest
from unittest.mock import patch
from xml.etree import ElementTree
from zipfile import ZipFile

from PIL import Image, ImageDraw, PngImagePlugin

import worker


def image(size=(8, 8)):
    buf = BytesIO()
    page = Image.new("RGBA", size, (0, 0, 0, 0))
    page.putpixel((0, 0), (0, 0, 0, 255))
    metadata = PngImagePlugin.PngInfo()
    metadata.add_text("comment", "private")
    page.save(buf, format="PNG", pnginfo=metadata)
    return buf.getvalue()


SCORE = b"""<score-partwise>
  <identification><source>private/page.png</source>
    <miscellaneous>
      <miscellaneous-field name="source-file">private/page.png</miscellaneous-field>
      <miscellaneous-field name="source-uri">private/page.png</miscellaneous-field>
    </miscellaneous></identification>
  <part id="P"><measure number="1"><note>
    <pitch><step>G</step><octave>4</octave></pitch><duration>4</duration>
  </note></measure></part>
</score-partwise>"""


class WorkerTest(unittest.TestCase):
    def setUp(self):
        self.work = Path("test-results") / "omr-tests" / secrets.token_hex(12)
        self.work.mkdir(parents=True)
        self.addCleanup(shutil.rmtree, self.work)
        self.token = secrets.token_urlsafe(32)
        self.server = worker.Server(("127.0.0.1", 0), self.token, [], self.work)
        self.addCleanup(self.server.server_close)
        thread = threading.Thread(target=self.server.serve_forever, args=(0.01,))
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(self.server.shutdown)

    def post(self, data, status, code=None, path="/v1/recognize", **headers):
        headers = {"Authorization": "Bearer " + self.token, "Content-Type": "image/png", **headers}
        conn = HTTPConnection(*self.server.server_address, timeout=5)
        try:
            conn.request("POST", path, data, headers)
            response = conn.getresponse()
            body = response.read()
            self.assertEqual(status, response.status)
            self.assertEqual("no-store", response.getheader("Cache-Control"))
            self.assertEqual(str(len(body)), response.getheader("Content-Length"))
            if code:
                self.assertEqual("application/json", response.getheader("Content-Type"))
                self.assertEqual({"error": code}, json.loads(body))
            else:
                self.assertEqual(worker.MUSIC_XML, response.getheader("Content-Type"))
            return body
        finally:
            conn.close()
            self.assertEqual([], list(self.work.iterdir()))

    def test_only_authenticated_bounded_png_requests_reach_the_cli(self):
        with patch.object(worker, "run_cli") as cli:
            self.post(b"bad", 404, "not_found", path="/wrong")
            self.post(b"bad", 401, "unauthorized", Authorization="")
            self.post(b"bad", 415, "invalid_image", **{"Content-Type": "application/pdf"})
            self.post(b"bad", 415, "invalid_image", **{"Content-Encoding": "gzip"})
            self.post(b"bad", 411, "length_required", **{"Content-Length": "bad"})
            self.post(b"", 413, "too_large")
            self.post(b"bad", 413, "too_large", **{"Content-Length": str(worker.MAX_BYTES + 1)})
            self.post(b"not an image", 415, "invalid_image")
            self.post(image((4097, 1)), 413, "too_large")
            with self.server.job:
                self.post(image(), 429, "busy")
            cli.assert_not_called()

    def test_image_is_flattened_and_export_paths_are_removed(self):
        def export(_command, folder, _deadline):
            with Image.open(folder / "page.png") as page:
                self.assertEqual("L", page.mode)
                self.assertEqual(0, page.getpixel((0, 0)))
                self.assertEqual(255, page.getpixel((1, 1)))
                self.assertNotIn("comment", page.info)
            with ZipFile(folder / "out" / "page.mxl", "w") as archive:
                archive.writestr("META-INF/container.xml",
                                 '<container><rootfiles><rootfile full-path="book.xml"/></rootfiles></container>')
                archive.writestr("book.xml", SCORE)

        with patch.object(worker, "run_cli", export):
            body = self.post(image(), 200)
            self.assertNotIn(b"private", body)
            self.assertEqual("G", ElementTree.fromstring(body).findtext(".//pitch/step"))
            self.assertNotIn(b"keyflow-head", body)

    def test_source_evidence_uses_unique_heads_not_export_order_or_invented_scores(self):
        sheet = """<sheet><picture width="200" height="100"/><scale><interline main="20"/></scale>
          <page><system><stack left="20"/><part id="1"><staff id="7"/>
            <measure id="1"><head-chords>10 11</head-chords></measure></part>
            <sig><inters><clef staff="7" shape="G_CLEF"/>
              <head id="2" pitch="2" staff="7" ctx-grade="0.615"><bounds x="140" y="40" w="20" h="12"/></head>
              <head id="1" pitch="2" staff="7" ctx-grade="0.902"><bounds x="40" y="40" w="20" h="12"/></head>
            </inters><relations>
              <relation source="10" target="1"><containment/></relation>
              <relation source="11" target="2"><containment/></relation>
            </relations></sig></system></page></sheet>"""
        score = """<score-partwise><identification><encoding><software>Audiveris 5.11.0</software>
          </encoding></identification><part id="P1"><measure number="1">
          <note default-x="10"><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration></note>
          <note default-x="60"><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration></note>
          </measure></part></score-partwise>"""

        def export(_command, folder, _deadline):
            (folder / "out" / "page.xml").write_text(score, encoding="utf-8")
            with ZipFile(folder / "out" / "page.omr", "w") as archive:
                archive.writestr("sheet#1/sheet#1.xml", project)

        with patch.object(worker, "run_cli", export):
            project = sheet
            xml = ElementTree.fromstring(self.post(image((200, 100)), 200))
            marks = [n.text.split() for n in xml.iter("other-notation")]
            self.assertEqual([["keyflow-head-v1", "0.90200000"], ["keyflow-head-v1", "0.61500000"]],
                             [mark[:2] for mark in marks])
            self.assertEqual([0.2, 0.4, 0.1, 0.12], list(map(float, marks[0][2:])))
            for project in (sheet.replace('x="140"', 'x="41"'), sheet.replace('width="200"', 'width="199"'),
                            sheet.replace('pitch="2"', 'pitch="-2"'), sheet.replace('ctx-grade="0.615"', ''),
                            sheet.replace('<head id="2"', '<head id="2"/><head id="2"'),
                            sheet.replace('<staff id="7"/>', '<staff id="7"/><staff id="7"/>'),
                            sheet.replace('w="20"', '')):
                self.assertNotIn(b"keyflow-head", self.post(image((200, 100)), 200))

    def test_only_block_enlarged_scans_are_smoothed_before_recognition(self):
        original = Image.new("L", (80, 80), 255)
        ImageDraw.Draw(original).line((8, 8, 71, 71), fill=0, width=3)
        destination = self.work / "page.png"
        for size in (original.size, (240, 80), (240, 240)):
            with self.subTest(size=size):
                source = original.resize(size, Image.Resampling.NEAREST)
                png = BytesIO()
                source.save(png, "PNG")
                worker.write_page(png.getvalue(), destination)
                with Image.open(destination) as page:
                    self.assertEqual(size, page.size)
                    if size == (240, 240):
                        self.assertEqual(255, page.getpixel((0, 0)))
                        self.assertLess(page.getpixel((120, 120)), 32)
                        self.assertTrue(any(0 < value < 255 for _, value in page.getcolors()))
                    else:
                        self.assertEqual(source.tobytes(), page.tobytes())

    def test_empty_invalid_and_multiple_movements_never_return_a_partial_score(self):
        cases = [
            ({}, "no_score"),
            ({"page.xml": b"<score-partwise/>"}, "no_score"),
            ({"page.xml": b"<invalid"}, "invalid_score"),
            ({"page.mxl": b"not an archive"}, "invalid_score"),
            ({"a.xml": SCORE, "b.musicxml": SCORE}, "multiple_movements"),
        ]
        for exports, error in cases:
            def export(_command, folder, _deadline):
                for name, payload in exports.items():
                    (folder / "out" / name).write_bytes(payload)

            with self.subTest(error=error), patch.object(worker, "run_cli", export):
                self.post(image(), 422, error)

    def test_alternative_readings_run_only_for_internal_defects_and_never_fail_the_job(self):
        def bar(clef, notes):
            return (f'<part id="P1"><measure number="1"><attributes><divisions>1</divisions>'
                    f'<time><beats>2</beats><beat-type>4</beat-type></time>{clef}</attributes>{notes}'
                    f'</measure></part>').encode()
        quarter = b"<note><pitch><step>%s</step><octave>4</octave></pitch><duration>%d</duration><voice>1</voice></note>"
        clef = "<clef><sign>G</sign><line>2</line></clef>"
        filled = b"<score-partwise>" + bar(clef, (quarter % (b"G", 2)).decode()) + b"</score-partwise>"
        unfilled = b"<score-partwise>" + bar(clef, (quarter % (b"G", 3)).decode()) + b"</score-partwise>"
        corrected = b"<score-partwise>" + bar(clef, (quarter % (b"A", 1) + quarter % (b"B", 1)).decode()) + b"</score-partwise>"
        calls = []
        deadlines = {}

        def export(_command, folder, deadline):
            calls.append(folder.name)
            deadlines[folder.name.startswith("omr-")] = deadline
            if folder.name == "contrast":
                with Image.open(folder / "page.png") as page:
                    self.assertEqual((0, 255), page.getextrema())
                (folder / "out" / "page.xml").write_bytes(self.alternative)
            else:
                (folder / "out" / "page.xml").write_bytes(self.primary)

        with patch.object(worker, "run_cli", export):
            self.primary, self.alternative = filled, corrected
            self.post(image(), 200)
            self.assertEqual(1, len(calls))
            calls.clear()
            self.primary = unfilled
            body = self.post(image(), 200)
            self.assertEqual(["contrast"], calls[1:])
            # Alternatives stop early enough for the primary result to be returned in time.
            self.assertEqual(deadlines[True] - worker.RESERVE, deadlines[False])
            self.assertEqual(["A", "B"], [s.text for s in ElementTree.fromstring(body).iter("step")])
            field = ElementTree.fromstring(body).find(".//miscellaneous-field[@name='keyflow-omr-readings']")
            self.assertEqual("2 readings; P1 measure 1 from reading 1", field.text)
            calls.clear()
            self.alternative = b"<invalid"
            body = self.post(image(), 200)
            self.assertEqual(["G"], [s.text for s in ElementTree.fromstring(body).iter("step")])
            self.assertNotIn(b"keyflow-omr-readings", body)

    def test_deadline_terminates_the_child_and_job_is_released_after_errors(self):
        self.server.command = [sys.executable, "-c", "import time; time.sleep(30)"]
        with patch.object(worker, "TIMEOUT", 0):
            self.post(image(), 504, "timeout")
        with patch.object(worker, "run_cli", side_effect=OSError("private path")):
            self.post(image(), 503, "unavailable")
        self.assertFalse(self.server.job.locked())

    def test_plain_http_restricted_to_loopback_and_empty_tokens_rejected(self):
        with self.assertRaises(ValueError):
            worker.Server(("0.0.0.0", 0), self.token, [], self.work)
        with self.assertRaises(ValueError):
            worker.Server(("127.0.0.1", 0), "", [], self.work)
