"""Compare original print fixtures or pinned historical scans with real, unedited OMR."""

import argparse
from hashlib import sha256
from http.client import HTTPSConnection
import json
from pathlib import Path
import secrets
import ssl
import subprocess
import threading
import time

import fitz

from worker import command, MAX_BYTES, MAX_PIXELS, MUSIC_XML, Server, TIMEOUT


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ORIGINALS = {"clean": ("page1", "page2"), "low-res": ("page1", "page2"), "piano": ("piano",)}


def recognize(args, data):
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.load_cert_chain(args.cert, args.key)
    client = ssl.create_default_context(cafile=str(args.cert))
    token = secrets.token_urlsafe(32)
    cli = command(args.audiveris, args.java)
    with Server(("127.0.0.1", 0), token, cli, args.work, tls) as server:
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        conn = HTTPSConnection(*server.server_address, timeout=TIMEOUT + 15, context=client)
        try:
            start = time.monotonic()
            conn.request("POST", "/v1/recognize", data, {
                "Authorization": "Bearer " + token, "Content-Type": "image/png",
            })
            response = conn.getresponse()
            payload = response.read(MAX_BYTES + 1)
            detail = f"HTTP {response.status}, {len(payload)} bytes, {time.monotonic() - start:.2f} s"
            if response.status != 200:
                raise ValueError(f"{detail}: {json.loads(payload)['error']}")
            if response.getheader("Content-Type") != MUSIC_XML or not 0 < len(payload) <= MAX_BYTES:
                raise ValueError(f"{detail}: invalid response")
            return payload, detail
        finally:
            conn.close()
            server.shutdown()
            thread.join()


def compare(reference, payload):
    result = subprocess.run(["node", "--import", "tsx", str(HERE / "compare.ts"), reference],
                            cwd=ROOT, input=payload, capture_output=True)
    if result.returncode:
        raise ValueError("Production importer rejected the result; run compare.ts on the export for details.")
    return json.loads(result.stdout)


def score_result(row, result, report_path, log_name):
    passed = (not result["missed"] and not result["extra"] and result["meter"] == result["expectedMeter"]
              and result["lengths"] == result["expectedLengths"]
              and result.get("notation") == result.get("expectedNotation"))
    row.update(status="PASS" if passed else "FAIL",
               actual=(f"{result['exact']}/{result['expected']} exact, {result['missed']} missed, "
                       f"{result['extra']} extra; {result['pitchInBar']} pitch in bar, "
                       f"{result['pitchStaffOnset']} with staff and onset; meter {result['meter']}, "
                       f"bar lengths {result['lengths']} (expected {result['expectedLengths']})"))
    if "notation" in result:
        row["actual"] += f"; notation {result['notation']} (expected {result['expectedNotation']})"
    if result["timingWarnings"]:
        row["actual"] += f"; flagged in review: {result['timingWarnings']}"
    if not passed:
        row["error"] = "The uncorrected transcription differs from the annotated score."
    if report_path:
        log = report_path.with_name(log_name)
        log.parent.mkdir(parents=True, exist_ok=True)
        log.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        row["log"] = log.as_posix()
    else:
        print(json.dumps(result), flush=True)


def evaluate(args, page, number):
    original = args.fixture in ORIGINALS
    reference = ORIGINALS[args.fixture][number - 1] if original else args.fixture
    source = f"{args.fixture}.pdf page {number}"
    mode = "existing MXL" if args.export else "HTTPS worker"
    method = "Offline Audiveris export" if args.export else "PNG → loopback HTTPS → Audiveris"
    method += " → parseOmrPages → Wait for Me"
    name = f"OMR {source} ({mode})"
    details = {"category": "OMR", "method": method, "input": source}
    if not args.export:
        image = page.get_pixmap(dpi=args.dpi, colorspace=fitz.csGRAY, alpha=False)
        if image.width * image.height > MAX_PIXELS or max(image.width, image.height) > 4096:
            raise SystemExit("Choose a lower DPI for this page.")
        data = image.tobytes("png")
        details["input"] += f", {args.dpi} dpi, {image.width} x {image.height}, {len(data)} bytes"
    print(details["input"], flush=True)
    execution = dict(details, name=f"{name}: import", expected="Playable review draft with original page and no invented confidence or regions")
    quality = dict(details, name=f"{name}: accuracy",
                   expected="Exact meter, lengths and all pitch/staff/onset/duration rows, no extras; " +
                            ("full page" if original else "annotated opening bars only"))
    if args.fixture == "piano":
        quality["expected"] += "; opening treble and bass clefs and a half rest"
    rows = [execution, quality]
    if original:
        positions = dict(details, name=f"{name}: source highlights",
                         expected="Every pitch has a grade and a crop centered within 2.5 PDF points of its notehead")
        rows.append(positions)
    try:
        if args.export:
            payload = args.export.read_bytes()
            detail = f"Existing {len(payload)}-byte export; no service call"
        else:
            payload, detail = recognize(args, data)
        print(detail, flush=True)
        result = compare(reference, payload)
    except (ValueError, OSError) as exc:
        execution.update(status="FAIL", actual="No comparable draft", error=str(exc))
        quality.update(status="NOT RUN", actual="Import failed; no accuracy score")
        if original:
            positions.update(status="NOT RUN", actual="Import failed; no source locations to compare")
    else:
        heads = result["heads"]
        evidence = f"{heads['graded']}/{heads['attacks']} played notes with notehead scores and bounds"
        if heads["graded"]:
            evidence += f" (scores {heads['min']} to {heads['max']})"
        execution.update(status="PASS", actual=f"{detail}; review draft, {result['parts']} part(s); {evidence}; "
                         f"waiting at first of {result['practiceGates']} practice gates")
        kind = "mxl" if args.export else f"worker-{args.dpi}dpi"
        score_result(quality, result, args.report, f"omr-{args.fixture}-p{number}-{kind}.json")
        if original:
            # Half a diatonic step on these exercises; pitch and position are checked together.
            offsets = [d for d in heads["offsets"] if d is not None]
            aligned = sum(d < 2.5 for d in offsets)
            positions.update(status="PASS" if aligned == result["expected"] and not result["extra"] else "FAIL",
                             actual=f"{aligned}/{result['expected']} graded noteheads aligned; {evidence}")
            if offsets:
                positions["actual"] += f"; maximum measured offset {max(offsets):.2f} pt"
            if positions["status"] == "FAIL":
                positions["error"] = "Unmatched notes, missing evidence or incorrect source locations."
            if "log" in quality:
                positions["log"] = quality["log"]
    return rows


def report(path, rows):
    for row in rows:
        print("KEYFLOW_RESULT " + json.dumps(row), flush=True)
    if path:
        path.parent.mkdir(parents=True, exist_ok=True)
        previous = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
        names = {row["name"] for row in rows}
        merged = [row for row in previous if row["name"] not in names] + rows
        path.write_text(json.dumps(merged, indent=2) + "\n", encoding="utf-8")


def main():
    catalog = json.loads((HERE / "reference.json").read_text(encoding="utf-8"))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", choices=(*(k for k in catalog if k != "method"), *ORIGINALS))
    parser.add_argument("--pdf", type=Path, help="Local pinned historical page")
    parser.add_argument("--dpi", type=int, default=200)
    parser.add_argument("--audiveris", type=Path)
    parser.add_argument("--java", type=Path)
    parser.add_argument("--work", type=Path)
    parser.add_argument("--cert", type=Path)
    parser.add_argument("--key", type=Path)
    parser.add_argument("--export", type=Path, help="Compare an existing historical MXL instead of running the service")
    parser.add_argument("--report", type=Path, help="Update a local JSON results array by test name")
    args = parser.parse_args()
    if not args.export and not all((args.audiveris, args.work, args.cert, args.key)):
        parser.error("Recognition requires --audiveris, --work, --cert and --key.")
    if not 100 <= args.dpi <= 300:
        parser.error("Choose 100–300 dpi.")
    if args.fixture in ORIGINALS:
        if args.export or args.pdf:
            parser.error("Use the original PDF in tests/fixtures and run the worker.")
        args.pdf = ROOT / "tests" / "fixtures" / "pdf" / f"{args.fixture}.pdf"
        numbers = range(1, len(ORIGINALS[args.fixture]) + 1)
    else:
        sample = catalog[args.fixture]
        if not args.pdf or sha256(args.pdf.read_bytes()).hexdigest() != sample["sha256"]:
            parser.error("This PDF does not match the public-domain reference page.")
        numbers = [sample["page"]]
    failed = False
    with fitz.open(args.pdf) as pdf:
        if len(pdf) != len(numbers):
            parser.error("Unexpected page count.")
        for index, number in enumerate(numbers):
            rows = evaluate(args, pdf[index], number)
            report(args.report, rows)
            failed |= any(row["status"] != "PASS" for row in rows)
    raise SystemExit(int(failed))


if __name__ == "__main__":
    main()
