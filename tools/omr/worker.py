"""Private, single-job Audiveris adapter. The client supplies only one PNG."""

import argparse
import hmac
import io
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import ssl
from statistics import median
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

from PIL import Image, ImageChops, ImageFilter, ImageOps

import ensemble
from noteheads import attach_noteheads


MAX_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 10_000_000
TIMEOUT = 180
# Alternative readings stop early enough to return the primary result within TIMEOUT.
RESERVE = 10
UPSCALE_BELOW = 20
UPSCALE = 4 / 3
ALTERNATIVE_PIXELS = 13_000_000
ALTERNATIVE_SIDE = 4800
MUSIC_XML = "application/vnd.recordare.musicxml+xml"
OCR_OFF = "org.audiveris.omr.text.tesseract.TesseractOCR.useOCR=false"


class Problem(Exception):
    def __init__(self, status, code):
        super().__init__(code)
        self.status = status
        self.code = code


def smooth_enlarged_scan(page):
    # Nearest-neighbor enlargement repeats entire rows AND columns. Soften
    # the block edges before clef detection, not the strokes of native print.
    sizes = []
    for axis, shift in enumerate(((1, 0), (0, 1))):
        changes = ImageChops.difference(page, ImageChops.offset(page, *shift)).getprojection()[axis]
        edges = [i for i, changed in enumerate(changes) if changed]
        runs = [b - a for a, b in zip(edges, edges[1:])]
        if len(runs) < 32:
            return page
        block = median(runs)
        if block < 2 or sum(r >= 2 and abs(r - block) <= 1 for r in runs) < 0.8 * len(runs):
            return page
        sizes.append(block)
    if abs(sizes[0] - sizes[1]) > 1:
        return page
    return page.filter(ImageFilter.GaussianBlur(min(3, min(sizes) / 2)))


def write_page(data, destination):
    if not data or len(data) > MAX_BYTES:
        raise Problem(413, "too_large")
    try:
        with Image.open(io.BytesIO(data), formats=["PNG"]) as image:
            width, height = image.size
            if max(width, height) > 4096 or width * height > MAX_PIXELS:
                raise Problem(413, "too_large")
            if getattr(image, "n_frames", 1) != 1:
                raise Problem(415, "invalid_image")
            image.verify()
        with Image.open(io.BytesIO(data), formats=["PNG"]) as image:
            # Do not pass through embedded metadata, transparency or extra bytes.
            rgba = image.convert("RGBA")
            page = Image.new("L", image.size, 255)
            page.paste(rgba.convert("L"), mask=rgba.getchannel("A"))
    except Image.DecompressionBombError as exc:
        raise Problem(413, "too_large") from exc
    except (OSError, ValueError, SyntaxError) as exc:
        raise Problem(415, "invalid_image") from exc
    smooth_enlarged_scan(page).save(destination, "PNG")
    return page.size


def xml_root(data):
    text = data.decode("utf-8-sig")
    if re.search(r"<!ENTITY|<!DOCTYPE[^>]*\[", text, flags=re.I):
        raise Problem(422, "invalid_score")
    return ElementTree.fromstring(text)


def read_entry(archive, name, limit):
    entry = archive.getinfo(name)
    if entry.file_size > limit:
        raise Problem(413, "too_large")
    with archive.open(entry) as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise Problem(413, "too_large")
    return xml_root(data)


def read_score(output, page_size):
    """Parse the single exported movement and attach notehead evidence. Returns (root, interline)."""
    files = [p for p in output.rglob("*") if p.suffix.lower() in (".mxl", ".xml", ".musicxml")]
    if not files:
        raise Problem(422, "no_score")
    if len(files) != 1:
        raise Problem(422, "multiple_movements")
    path = files[0]
    if not path.is_file() or path.is_symlink() or output.resolve() not in path.resolve().parents:
        raise Problem(422, "invalid_score")
    if path.stat().st_size > MAX_BYTES:
        raise Problem(413, "too_large")
    try:
        if path.suffix.lower() == ".mxl":
            with ZipFile(path) as archive:
                if len(archive.namelist()) > 128 or len(set(archive.namelist())) != len(archive.namelist()):
                    raise Problem(422, "invalid_score")
                container = read_entry(archive, "META-INF/container.xml", 65536)
                first = container.find("{*}rootfiles/{*}rootfile")
                if first is None:
                    raise Problem(422, "invalid_score")
                root = read_entry(archive, first.attrib["full-path"], MAX_BYTES)
        else:
            root = xml_root(path.read_bytes())
        interline = None
        project = path.with_suffix(".omr")
        if (root.findtext("identification/encoding/software") == "Audiveris 5.11.0"
                and project.is_file() and not project.is_symlink() and project.stat().st_size <= MAX_BYTES):
            with ZipFile(project) as archive:
                target = "sheet#1/sheet#1.xml"
                if archive.namelist().count(target) == 1 and archive.getinfo(target).file_size <= MAX_BYTES:
                    sheet = read_entry(archive, target, MAX_BYTES)
                    attach_noteheads(root, sheet, page_size)
                    spacing = sheet.find("scale/interline")
                    if spacing is not None and spacing.get("main", "").isdigit():
                        interline = int(spacing.get("main"))
    except (KeyError, ElementTree.ParseError, ValueError, BadZipFile, RuntimeError) as exc:
        raise Problem(422, "invalid_score") from exc
    if root.tag.split("}")[-1] not in ("score-partwise", "score-timewise") or not any(
        note.find("{*}pitch") is not None and note.find("{*}duration") is not None
        for note in root.iterfind(".//{*}note")
    ):
        raise Problem(422, "no_score")
    return root, interline


def export_score(root, details=None):
    # Audiveris includes absolute worker paths in both fields in its export.
    for identification in root.findall("{*}identification"):
        for source in identification.findall("{*}source"):
            identification.remove(source)
        for misc in identification.findall("{*}miscellaneous"):
            for field in misc.findall("{*}miscellaneous-field"):
                if field.get("name") in ("source-file", "source-uri"):
                    misc.remove(field)
    if details and (details["parts"] or details["replaced"]):
        identification = root.find("{*}identification")
        if identification is None:
            identification = ElementTree.Element("identification")
            root.insert(next((i for i, c in enumerate(root) if c.tag.split("}")[-1] in ("part-list", "defaults",
                         "credit")), 0), identification)
        misc = identification.find("{*}miscellaneous")
        if misc is None:
            misc = ElementTree.SubElement(identification, "miscellaneous")
        field = ElementTree.SubElement(misc, "miscellaneous-field", name="keyflow-omr-readings")
        field.text = "; ".join(
            [f"{details['readings']} readings"]
            + [f"part {p['part']} from reading {p['reading']} ({p['reason']})" for p in details["parts"]]
            + [f"{r['part']} measure {r['measure']} from reading {r['reading']}" for r in details["replaced"]])
    result = ElementTree.tostring(root, encoding="utf-8", xml_declaration=True)
    if len(result) > MAX_BYTES:
        raise Problem(413, "too_large")
    return result


def command(audiveris, java=None):
    launcher = Path(audiveris).resolve(strict=True)
    if not launcher.is_file():
        raise ValueError("Specify the Audiveris executable, not a directory.")
    if java is None and os.name != "nt":
        return [str(launcher)]
    # Bypass the Windows GUI launcher so the bounded process is the JVM itself.
    runtime = Path(java) if java else launcher.parent / "runtime" / "bin" / "java.exe"
    app = launcher.parent / "app"
    if not runtime.is_file() or not (app / "audiveris.jar").is_file():
        raise ValueError("Expected a Java 25 runtime and Audiveris app directory.")
    return [str(runtime.resolve()), "--add-exports=java.desktop/sun.awt.image=ALL-UNNAMED",
            "--enable-native-access=ALL-UNNAMED", "-cp", str(app / "*"), "Audiveris"]


def run_cli(base_command, folder, deadline):
    env = {k: os.environ[k] for k in ("PATH", "SystemRoot", "WINDIR", "ProgramFiles(x86)", "LANG")
           if k in os.environ}
    env.update({k: str(folder) for k in (
        "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "TEMP", "TMP", "TMPDIR",
        "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME")})
    env["_JAVA_OPTIONS"] = (f'"-Duser.home={folder}" "-Djava.io.tmpdir={folder}" '
                            "-Djava.awt.headless=true -XX:ActiveProcessorCount=4 -Xmx2048m")
    args = [*base_command, "-batch", "-constant", OCR_OFF, "-transcribe",
            "-export", "-output", "out", "--", "page.png"]
    with subprocess.Popen(
        args, cwd=folder, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL, start_new_session=os.name != "nt",
    ) as proc:
        try:
            status = proc.wait(timeout=max(0, deadline - time.monotonic()))
        except subprocess.TimeoutExpired as exc:
            if os.name == "nt":
                proc.kill()
            else:
                os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
            raise Problem(504, "timeout") from exc
    if status:
        raise Problem(422, "recognition_failed")


def conditioned_pages(page, interline):
    """Content-independent alternatives for the same page, in fixed order."""
    # Audiveris classifies dots, flags and clefs poorly below about 20 px between staff lines.
    if interline and interline < UPSCALE_BELOW:
        factor = min(UPSCALE, (ALTERNATIVE_PIXELS / (page.width * page.height)) ** 0.5,
                     ALTERNATIVE_SIDE / max(page.size))
        if factor >= 1.1:
            size = (round(page.width * factor), round(page.height * factor))
            yield "resampled", page.resize(size, Image.Resampling.LANCZOS)
    # Stretch faded ink and toned paper to the full gray range.
    yield "contrast", ImageOps.autocontrast(page, cutoff=1)


def recognize(data, base_command, work):
    deadline = time.monotonic() + TIMEOUT
    folder = Path(work).resolve() / ("omr-" + secrets.token_hex(12))
    folder.mkdir(mode=0o700)
    try:
        output = folder / "out"
        output.mkdir()
        page_size = write_page(data, folder / "page.png")
        started = time.monotonic()
        run_cli(base_command, folder, deadline)
        root, interline = read_score(output, page_size)
        details = None
        if ensemble.needs_alternatives(root):
            readings = [root]
            primary_seconds = time.monotonic() - started
            with Image.open(folder / "page.png") as page:
                page.load()
            for name, image in conditioned_pages(page, interline):
                # Leave the primary result deliverable if an alternative is slow or fails.
                budget = deadline - RESERVE
                if budget - time.monotonic() < 1.5 * primary_seconds * image.width * image.height / (
                        page.width * page.height) + 5:
                    break
                variant = folder / name
                (variant / "out").mkdir(parents=True)
                image.save(variant / "page.png", "PNG")
                try:
                    run_cli(base_command, variant, budget)
                    readings.append(read_score(variant / "out", image.size)[0])
                except Problem:
                    pass
            root, details = ensemble.fuse(readings)
        score = export_score(root, details)
        if time.monotonic() > deadline:
            raise Problem(504, "timeout")
        return score
    finally:
        shutil.rmtree(folder)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_error(self, code, *args):
        self.reply(code, {"error": "invalid_request"})

    def reply(self, status, content):
        self.close_connection = True
        is_score = isinstance(content, bytes)
        body = content if is_score else json.dumps(content).encode("utf-8")
        self.send_response_only(status)
        self.send_header("Content-Type", MUSIC_XML if is_score else "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)

    def read_page(self):
        if self.path != "/v1/recognize":
            raise Problem(404, "not_found")
        credentials = self.headers.get_all("Authorization", [])
        if len(credentials) != 1 or not hmac.compare_digest(
            credentials[0].encode("latin-1"), self.server.authorization
        ):
            raise Problem(401, "unauthorized")
        if (self.headers.get_content_type() != "image/png" or "Transfer-Encoding" in self.headers
                or "Content-Encoding" in self.headers):
            raise Problem(415, "invalid_image")
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1 or not re.fullmatch("[0-9]{1,10}", lengths[0]):
            raise Problem(411, "length_required")
        length = int(lengths[0])
        if not 0 < length <= MAX_BYTES:
            raise Problem(413, "too_large")
        data = self.rfile.read(length)
        if len(data) != length:
            raise Problem(400, "incomplete_image")
        return data

    def do_POST(self):
        try:
            data = self.read_page()
            if not self.server.job.acquire(blocking=False):
                raise Problem(429, "busy")
            try:
                result = recognize(data, self.server.command, self.server.work)
            finally:
                self.server.job.release()
        except Problem as exc:
            self.reply(exc.status, {"error": exc.code})
        except Exception:
            self.reply(503, {"error": "unavailable"})
        else:
            self.reply(200, result)


class Server(ThreadingHTTPServer):
    daemon_threads = False

    def __init__(self, address, token, base_command, work, tls=None):
        if not re.fullmatch(r"[!-~]{32,512}", token):
            raise ValueError("Set KEYFLOW_OMR_TOKEN to a long random bearer token.")
        if tls is None and address[0] != "127.0.0.1":
            raise ValueError("HTTP is allowed only on loopback behind a trusted TLS proxy.")
        self.authorization = ("Bearer " + token).encode("ascii")
        self.command = base_command
        self.work = work
        self.job = threading.Lock()
        self.slots = threading.BoundedSemaphore(4)
        super().__init__(address, Handler)
        if tls:
            self.socket = tls.wrap_socket(self.socket, server_side=True, do_handshake_on_connect=False)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            self.close_request(request)
            return
        request.settimeout(20)
        super().process_request(request, client_address)

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()

    def handle_error(self, request, client_address):
        # Disconnects or TLS failures must not log headers or request contents.
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audiveris", type=Path, required=True)
    parser.add_argument("--java", type=Path, help="Optional Java 25 for a portable app directory")
    parser.add_argument("--work", type=Path, required=True, help="Existing private job directory")
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", default=8443, type=int)
    parser.add_argument("--cert", type=Path)
    parser.add_argument("--key", type=Path)
    parser.add_argument("--loopback-proxy", action="store_true", help="TLS terminates at your local proxy")
    args = parser.parse_args()
    if not args.work.is_dir():
        parser.error("--work must point to an existing private directory")
    tls = None
    if args.loopback_proxy:
        if args.bind != "127.0.0.1" or args.cert or args.key:
            parser.error("Proxy mode requires 127.0.0.1 and no TLS files")
    else:
        if not args.cert or not args.key:
            parser.error("Provide --cert and --key for a trusted TLS certificate")
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.minimum_version = ssl.TLSVersion.TLSv1_2
        tls.load_cert_chain(args.cert, args.key)
    with Server((args.bind, args.port), os.environ.get("KEYFLOW_OMR_TOKEN", ""),
                command(args.audiveris, args.java), args.work, tls) as server:
        server.serve_forever()


if __name__ == "__main__":
    main()
