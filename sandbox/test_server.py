"""Sandbox tests. Run inside the image with the production capabilities:

    docker run --rm --init --read-only --tmpfs /runs --tmpfs /tmp \
      --cap-drop ALL --cap-add SETUID --cap-add SETGID --cap-add CHOWN \
      --cap-add DAC_OVERRIDE --cap-add FOWNER --cap-add KILL \
      -v "$PWD/sandbox:/tests:ro" overtchat-sandbox-test \
      python -B -m unittest discover -s /tests -p 'test_*.py'
"""

import base64
import io
import json
import os
import shutil
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

sys.path.insert(0, "/opt/overtchat")
import server  # noqa: E402


def encode(text: str | bytes) -> str:
    return base64.b64encode(text.encode() if isinstance(text, str) else text).decode()


def run(code: str, files=None, **options) -> dict:
    return server.run({"code": code, "files": files or [], **options})


def outputs(result: dict) -> dict[str, bytes]:
    return {entry["path"]: base64.b64decode(entry["data"]) for entry in result["files"]}


class SandboxTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.RUNS_DIR.mkdir(mode=0o711, exist_ok=True)
        error = server.self_test()
        if error:
            raise RuntimeError(f"self-test failed: {error}")

    def test_runs_code_and_reports_output(self):
        result = run("print('hello'); import sys; print('warn', file=sys.stderr)")
        self.assertEqual(result["exit_code"], 0)
        self.assertEqual(result["stdout"], "hello\n")
        self.assertEqual(result["stderr"], "warn\n")
        self.assertFalse(result["timed_out"])
        self.assertEqual(result["files"], [])

    def test_reports_failures(self):
        result = run("raise ValueError('bad input')")
        self.assertEqual(result["exit_code"], 1)
        self.assertIn("ValueError: bad input", result["stderr"])

    def test_reads_uploads_read_only_through_both_paths(self):
        result = run(
            "import pandas as pd\n"
            "print(pd.read_csv('uploads/sales.csv')['amount'].sum())\n"
            "print(open('/mnt/data/uploads/sales.csv').readline().strip())\n"
            "try:\n"
            "    open('uploads/sales.csv', 'a').write('x')\n"
            "except PermissionError:\n"
            "    print('read-only')\n",
            files=[{"name": "sales.csv", "data": encode("region,amount\nnorth,10\nsouth,32\n")}],
        )
        self.assertEqual(result["stdout"].split(), ["42", "region,amount", "read-only"])

    def test_returns_files_written_to_outputs(self):
        result = run(
            "import os\n"
            "os.makedirs('outputs/nested', exist_ok=True)\n"
            "open('outputs/report.csv', 'w').write('a,b\\n1,2\\n')\n"
            "open('/mnt/data/outputs/nested/notes.md', 'w').write('# Notes')\n"
            "open('tmp/scratch.txt', 'w').write('not returned')\n"
        )
        self.assertEqual(
            outputs(result),
            {"outputs/nested/notes.md": b"# Notes", "outputs/report.csv": b"a,b\n1,2\n"},
        )
        media = {entry["name"]: entry["media_type"] for entry in result["files"]}
        self.assertEqual(media["report.csv"], "text/csv")

    def test_shows_charts_as_images(self):
        result = run(
            "import matplotlib.pyplot as plt\n"
            "plt.plot([1, 2, 3], [3, 1, 2]); plt.title('Shown'); plt.show()\n"
            "plt.figure(); plt.bar(['a', 'b'], [1, 2])\n"
        )
        files = outputs(result)
        self.assertEqual(sorted(files), ["outputs/figure-1.png", "outputs/figure-2.png"])
        for data in files.values():
            self.assertTrue(data.startswith(b"\x89PNG"))
        # Charts the code saved itself are returned once, under its name.
        result = run(
            "import matplotlib.pyplot as plt\n"
            "plt.plot([1, 2]); plt.savefig('outputs/line.png')\n"
            "plt.figure(); plt.bar(['a'], [1]); plt.savefig('outputs/bar.png'); plt.show()\n"
        )
        self.assertEqual(sorted(outputs(result)), ["outputs/bar.png", "outputs/line.png"])

    def test_renders_cjk_text_in_charts(self):
        # Matplotlib warns on stderr about every glyph a font lacks, so a
        # silent run with the CJK face resolved is a rendered title, not boxes.
        result = run(
            "import matplotlib\n"
            "from matplotlib import font_manager\n"
            "import matplotlib.pyplot as plt\n"
            "plt.plot([-2, -1, 0, 1], [3, 1, 2, 4]); plt.title('销售额 売上 매출'); plt.show()\n"
            "print(matplotlib.rcParams['font.family'])\n"
            "print(matplotlib.rcParams['axes.unicode_minus'])\n"
            "print(font_manager.findfont('Noto Sans CJK SC', fallback_to_default=False))\n"
        )
        self.assertEqual(result["exit_code"], 0, result["stderr"])
        self.assertEqual(result["stderr"], "")
        lines = result["stdout"].splitlines()
        self.assertEqual(lines[0], "['DejaVu Sans', 'Noto Sans CJK SC']")
        self.assertEqual(lines[1], "False")
        self.assertIn("NotoSansCJK", lines[2])
        self.assertTrue(outputs(result)["outputs/figure-1.png"].startswith(b"\x89PNG"))

    def test_reads_cjk_pdfs_with_cid_fonts(self):
        # A non-embedded CID font with the Adobe-GB1 ordering needs the poppler
        # CMaps; without them pdftotext and pdftoppm report a missing language
        # pack and return no text.
        result = run(
            "import subprocess\n"
            "from reportlab.pdfbase import pdfmetrics\n"
            "from reportlab.pdfbase.cidfonts import UnicodeCIDFont\n"
            "from reportlab.pdfgen import canvas\n"
            "pdfmetrics.registerFont(UnicodeCIDFont('STSong-Light'))\n"
            "page = canvas.Canvas('tmp/report.pdf')\n"
            "page.setFont('STSong-Light', 24); page.drawString(72, 700, '销售额')\n"
            "page.save()\n"
            "text = subprocess.run(['pdftotext', 'tmp/report.pdf', '-'], check=True,\n"
            "                      capture_output=True, text=True)\n"
            "print(text.stdout.strip()); print(text.stderr.strip())\n"
            "image = subprocess.run(['pdftoppm', '-r', '72', '-png', '-singlefile', 'tmp/report.pdf',\n"
            "                        'outputs/page'], check=True, capture_output=True, text=True)\n"
            "print(image.stderr.strip())\n"
        )
        self.assertEqual(result["exit_code"], 0, result["stderr"])
        # The text, then an empty stderr from each tool.
        self.assertEqual(result["stdout"], "销售额\n\n\n")
        self.assertTrue(outputs(result)["outputs/page.png"].startswith(b"\x89PNG"))

    def test_builds_documents_with_the_bundled_libraries(self):
        result = run(
            "import docx, openpyxl, pptx, pypdf, pdfplumber, reportlab, PIL, yaml, bs4, markdown\n"
            "document = docx.Document()\n"
            "document.add_heading('Title', 1)\n"
            "document.add_paragraph('one', style='List Bullet')\n"
            "document.save('outputs/a.docx')\n"
            "print([p.text for p in docx.Document('outputs/a.docx').paragraphs])\n"
        )
        self.assertEqual(result["exit_code"], 0, result["stderr"])
        self.assertEqual(result["stdout"].strip(), "['Title', 'one']")
        with zipfile.ZipFile(io.BytesIO(outputs(result)["outputs/a.docx"])) as archive:
            self.assertIn("word/document.xml", archive.namelist())

    @unittest.skipUnless(server.TIER == "full", "full tier only")
    def test_full_tier_converts_and_recognizes_text(self):
        result = run(
            "import subprocess\n"
            "open('tmp/a.md', 'w').write('# Quarterly report\\n\\n- Revenue grew\\n')\n"
            "subprocess.run(['pandoc', 'tmp/a.md', '-o', 'outputs/report.docx'], check=True)\n"
            "subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', 'outputs',\n"
            "                'outputs/report.docx'], check=True, capture_output=True)\n"
            "subprocess.run(['pdftoppm', '-r', '150', '-png', '-f', '1', '-l', '1', 'outputs/report.pdf',\n"
            "                'tmp/page'], check=True)\n"
            "import glob, pytesseract\n"
            "from PIL import Image\n"
            "print(pytesseract.image_to_string(Image.open(glob.glob('tmp/page*.png')[0])))\n"
            "import scipy, sklearn, seaborn, statsmodels, cv2\n",
            timeout_seconds=180,
        )
        self.assertEqual(result["exit_code"], 0, result["stderr"])
        self.assertIn("Quarterly report", result["stdout"])
        self.assertEqual(sorted(outputs(result)), ["outputs/report.docx", "outputs/report.pdf"])

    def test_cannot_open_network_sockets(self):
        result = run(
            "import socket, urllib.request\n"
            "for family in (socket.AF_INET, socket.AF_INET6):\n"
            "    try:\n"
            "        socket.socket(family, socket.SOCK_STREAM)\n"
            "        print('open')\n"
            "    except PermissionError:\n"
            "        print('denied')\n"
            "try:\n"
            "    urllib.request.urlopen('http://127.0.0.1:8080/healthz', timeout=2)\n"
            "except Exception as error:\n"
            "    print(type(error).__name__)\n"
            "a, b = socket.socketpair()\n"
            "a.send(b'local'); print(b.recv(5).decode())\n"
        )
        self.assertEqual(result["stdout"].split(), ["denied", "denied", "URLError", "local"])

    def test_runs_as_an_unprivileged_user(self):
        result = run(
            "import os\n"
            "print(os.getuid() >= 20000, os.geteuid() == os.getuid())\n"
            "for attempt in (lambda: os.setuid(0), lambda: os.unshare(os.CLONE_NEWUSER),\n"
            "                lambda: open('/proc/1/environ').read(), lambda: open('/etc/x', 'w')):\n"
            "    try:\n"
            "        attempt(); print('allowed')\n"
            "    except OSError as error:\n"
            "        print(type(error).__name__)\n"
        )
        lines = result["stdout"].splitlines()
        self.assertEqual(lines[0], "True True")
        self.assertNotIn("allowed", lines[1:], result)

    def test_runs_are_isolated_and_cleaned_up(self):
        first = run(
            "import os, subprocess\n"
            "open('/tmp/left-behind', 'w').write('secret')\n"
            "open('/dev/shm/left-behind', 'w').write('secret')\n"
            "subprocess.Popen(['sleep', '60'], start_new_session=True)\n"
            "print(os.getcwd())\n"
        )
        run_dir = first["stdout"].strip()
        self.assertFalse(Path(run_dir).exists())
        self.assertFalse(Path("/tmp/left-behind").exists())
        self.assertFalse(Path("/dev/shm/left-behind").exists())
        for uid in range(server.FIRST_UID, server.FIRST_UID + server.MAX_RUNS):
            self.assertEqual(server.processes_of(uid), [])

        # A concurrent run cannot read another run's directory or private files.
        started = threading.Event()
        holder: dict = {}

        def hold():
            holder["result"] = run(
                "import os, time\n"
                "open('/tmp/private', 'w').write('mine')\n"
                "print(os.getcwd(), flush=True)\n"
                "open('/tmp/ready', 'w').close()\n"
                "time.sleep(3)\n"
            )

        thread = threading.Thread(target=hold)
        thread.start()
        for _ in range(100):
            if Path("/tmp/ready").exists():
                started.set()
                break
            time.sleep(0.05)
        self.assertTrue(started.is_set())
        snoop = run(
            "import os\n"
            "try:\n"
            "    print(open('/tmp/private').read())\n"
            "except PermissionError:\n"
            "    print('denied file')\n"
            "try:\n"
            "    print(os.listdir('/runs'))\n"
            "except PermissionError:\n"
            "    print('denied listing')\n"
        )
        thread.join()
        self.assertEqual(snoop["stdout"].split("\n")[:2], ["denied file", "denied listing"])

    def test_stops_runs_at_the_timeout(self):
        started = time.monotonic()
        result = run("while True: pass", timeout_seconds=2)
        self.assertTrue(result["timed_out"])
        self.assertEqual(result["signal"], "SIGKILL")
        self.assertLess(time.monotonic() - started, 10)

    def test_limits_memory(self):
        result = run("x = bytearray(8 * 1024 ** 3)")
        self.assertEqual(result["exit_code"], 1)
        self.assertIn("MemoryError", result["stderr"])

    def test_truncates_long_output(self):
        result = run("print('x' * 200_000)")
        self.assertEqual(len(result["stdout"]), server.MAX_STREAM_BYTES)
        self.assertTrue(result["stdout_truncated"])

    def test_limits_and_filters_returned_files(self):
        result = run(
            "import os\n"
            "for i in range(25):\n"
            "    open(f'outputs/file-{i:02}.txt', 'w').write(str(i))\n"
            "os.symlink('/etc/passwd', 'outputs/passwd')\n"
        )
        self.assertEqual(len(result["files"]), server.MAX_OUTPUT_FILES)
        reasons = {entry["path"]: entry["reason"] for entry in result["skipped_files"]}
        self.assertEqual(reasons["outputs/passwd"], "not a regular file")
        self.assertEqual(
            sum(reason == "too many files" for reason in reasons.values()), 5
        )
        self.assertNotIn(b"root:", b"".join(outputs(result).values()))

    def test_validates_requests(self):
        cases = [
            ({"code": ""}, "Provide code"),
            ({"code": "x" * (server.MAX_CODE_CHARS + 1)}, "too long"),
            ({"code": "1", "language": "ruby"}, "Only Python"),
            ({"code": "1", "timeout_seconds": 0}, "timeout_seconds"),
            ({"code": "1", "timeout_seconds": True}, "timeout_seconds"),
            ({"code": "1", "files": [{"name": "a", "data": "!!"}]}, "Invalid data"),
            ({"code": "1", "files": [{"name": "a", "data": ""}, {"name": "a", "data": ""}]}, "Duplicate"),
            ({"code": "1", "files": [{"name": "..", "data": ""}]}, "Invalid file name"),
            ({"code": "1", "files": [{"name": "\u00e9" * 128, "data": ""}]}, "Invalid file name"),
            ({"code": "1", "files": [{"name": "a\ud800", "data": ""}]}, "Invalid file name"),
        ]
        for payload, message in cases:
            with self.subTest(message=message):
                with self.assertRaises(server.RequestError) as raised:
                    server.run(payload)
                self.assertIn(message, str(raised.exception))
        result = run(
            "import os; print(sorted(os.listdir('uploads')))",
            files=[{"name": "../escape.txt", "data": encode("x")}],
        )
        self.assertEqual(result["stdout"].strip(), "['.._escape.txt']")
        long_name = "\u00e9" * 125 + ".csv"
        result = run(
            "import os; print(os.listdir('uploads') == [%r])" % long_name,
            files=[{"name": long_name, "data": encode("x")}],
        )
        self.assertEqual(result["stdout"].strip(), "True")

    def test_lists_packages_tools_and_skills(self):
        packages = server.versions()
        for name in ("numpy", "pandas", "matplotlib", "pillow", "python-docx", "openpyxl"):
            self.assertIn(name, packages)
        names = [skill["name"] for skill in server.skills()]
        self.assertEqual(
            names,
            ["charts", "images", "pdf", "presentations", "spreadsheets", "word-documents"],
        )
        for skill in server.skills():
            self.assertTrue(skill["description"])
            self.assertTrue(Path(skill["path"]).is_file())
        presentations = next(skill for skill in server.skills() if skill["name"] == "presentations")
        self.assertIn("deckkit", presentations["description"])


class DeckKitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.RUNS_DIR.mkdir(mode=0o711, exist_ok=True)
        error = server.self_test()
        if error:
            raise RuntimeError(f"self-test failed: {error}")

    def test_builds_an_editable_deck_and_preview(self):
        result = run(
            "from deckkit import Deck, check, inventory\n"
            "deck = Deck(theme='swiss', footer='Test deck')\n"
            "deck.title_slide('A clear action title', subtitle='A subtitle')\n"
            "deck.metrics('Three numbers', ["
            "{'value': '1', 'label': 'One'}, "
            "{'value': '2', 'label': 'Two'}, "
            "{'value': '3', 'label': 'Three'}])\n"
            "deck.bullets('Next steps', ['First move', 'Second move'])\n"
            "report = deck.save('outputs/deck.pptx', preview_path='outputs/deck-preview.png')\n"
            "print('slides', report['slides'])\n"
            "print('preview', bool(report.get('preview')))\n"
            "print('inventory', len(inventory(deck.prs)))\n"
            "print('issues', len(check(deck.prs)))\n"
        )
        self.assertEqual(result["exit_code"], 0, result["stderr"])
        self.assertIn("slides 3", result["stdout"])
        self.assertIn("inventory 3", result["stdout"])
        self.assertIn("issues 0", result["stdout"])
        files = outputs(result)
        self.assertIn("outputs/deck.pptx", files)
        with zipfile.ZipFile(io.BytesIO(files["outputs/deck.pptx"])) as archive:
            names = archive.namelist()
            self.assertIn("ppt/presentation.xml", names)
            self.assertIn("ppt/slides/slide1.xml", names)
        if shutil.which("soffice") and shutil.which("pdftoppm"):
            self.assertIn("preview True", result["stdout"])
            self.assertIn("outputs/deck-preview.png", files)
        else:
            self.assertIn("preview False", result["stdout"])

    def test_detects_wrapped_heading_overflow_in_an_existing_deck(self):
        result = run(
            "from pptx import Presentation\n"
            "from pptx.enum.text import MSO_AUTO_SIZE\n"
            "from pptx.util import Inches, Pt\n"
            "from deckkit import check\n"
            "prs = Presentation()\n"
            "slide = prs.slides.add_slide(prs.slide_layouts[6])\n"
            "box = slide.shapes.add_textbox(Inches(1), Inches(1), Inches(3.06), Inches(0.84))\n"
            "frame = box.text_frame\n"
            "frame.word_wrap = True\n"
            "frame.auto_size = MSO_AUTO_SIZE.NONE\n"
            "frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = 0\n"
            "for index, text in enumerate(['Infrastructure and', 'critical customer incidents']):\n"
            "    p = frame.paragraphs[0] if index == 0 else frame.add_paragraph()\n"
            "    p.line_spacing = 1.06\n"
            "    run = p.add_run()\n"
            "    run.text = text\n"
            "    run.font.name = 'DejaVu Sans'\n"
            "    run.font.size = Pt(21)\n"
            "    run.font.bold = True\n"
            "assert any(issue['kind'] == 'text-overflow' for issue in check(prs)), check(prs)\n"
            "box.height = Inches(1.3)\n"
            "assert not check(prs), check(prs)\n"
            "box.height = Inches(0.84)\n"
            "frame._bodyPr.set('vert', 'vert270')\n"
            "assert not check(prs), check(prs)\n"
        )
        self.assertEqual(result["exit_code"], 0, result["stderr"])

    def test_every_archetype_passes_its_own_layout_check(self):
        result = run(
            "from PIL import Image\n"
            "from deckkit import Deck\n"
            "Image.new('RGB', (1600, 1000), '#8899aa').save('tmp/photo.png')\n"
            "deck = Deck(theme='editorial', footer='Test deck')\n"
            "deck.title_slide('A clear action title', subtitle='A subtitle', kicker='Kicker')\n"
            "deck.section(1, 'A chapter', subtitle='What follows')\n"
            "deck.statement('One strong claim without bullets', kicker='Claim', source='Source: test')\n"
            "deck.bullets('Three moves', ['First move', 'Second move', 'Third move'], takeaway='One takeaway.')\n"
            "deck.cards('Three options', [{'title': t, 'body': 'Detail'} for t in ('One', 'Two', 'Three')])\n"
            "deck.metrics('Three numbers', [{'value': str(i), 'label': 'Label'} for i in (1, 2, 3)])\n"
            "deck.compare('Before and after', {'title': 'Before', 'items': ['Slow']}, {'title': 'After', 'items': ['Fast']})\n"
            "deck.timeline('Three phases', [{'label': f'Q{i}', 'title': 'Step', 'detail': 'Detail'} for i in (1, 2, 3)])\n"
            "deck.quote('A short quote that stands on its own.', author='A. Person', role='Role')\n"
            "for side in ('right', 'left', 'full'):\n"
            "    deck.image('tmp/photo.png', title='A photo', body='Caption text.', side=side)\n"
            "deck.table('A table', ['A', 'B'], [['1', '2'], ['3', '4']])\n"
            "deck.chart('A chart', ['Q1', 'Q2'], {'Sales': [1, 2]})\n"
            "deck.closing('Danke', subtitle='Questions', contact='team@example.test')\n"
            "report = deck.save('outputs/all.pptx', preview=False)\n"
            "assert report['slides'] == 15, report['slides']\n"
            "assert not report['issues'], report['issues']\n"
            "assert not report['warnings'], report['warnings']\n"
        )
        self.assertEqual(result["exit_code"], 0, result["stderr"])

    def test_builds_two_rows_of_cards_with_offline_icons(self):
        result = run(
            "from PIL import Image\n"
            "from pptx.enum.shapes import MSO_SHAPE_TYPE\n"
            "from deckkit import Deck, check, icon_names, icon_png, icon_svg\n"
            "names = icon_names()\n"
            "assert sum(not name.startswith('filled/') for name in names) > 5000\n"
            "assert sum(name.startswith('filled/') for name in names) > 1300\n"
            "assert 'rocket' in icon_names('rocket')\n"
            "assert icon_names('filled/heart', limit=1) == ('filled/heart',)\n"
            "icon = Image.open(icon_png('rocket', '#002F5C'))\n"
            "assert icon.getchannel('A').getextrema() == (0, 255)\n"
            "opaque = [p for p in icon.get_flattened_data() if p[3] == 255]\n"
            "assert all(p == (0, 47, 92, 255) for p in opaque)\n"
            "assert b'#002f5c' in icon_svg('filled/heart', '#002F5C')\n"
            "assert Image.open(icon_png('filled/heart')).size == (128, 128)\n"
            "deck = Deck(theme='cobalt')\n"
            "slide = deck.cards('Six steps', ["
            "{'title': f'Step {i}', 'body': 'A short description.', 'icon': 'rocket'} "
            "for i in range(6)])\n"
            "pictures = [shape for shape in slide.shapes if shape.shape_type == MSO_SHAPE_TYPE.PICTURE]\n"
            "assert len(pictures) == 6 and len({shape.top for shape in pictures}) == 2\n"
            "assert not check(deck.prs), check(deck.prs)\n"
        )
        self.assertEqual(result["exit_code"], 0, result["stderr"])

    def test_appends_to_a_brand_deck(self):
        result = run(
            "from deckkit import Deck\n"
            "base = Deck(theme='cobalt', footer='Brand')\n"
            "base.title_slide('Base deck')\n"
            "base.save('outputs/base.pptx', preview=False)\n"
            "deck = Deck(template='outputs/base.pptx', append=True, footer='Brand')\n"
            "deck.bullets('More', ['One move', 'Two move'])\n"
            "print('slides', len(deck.prs.slides))\n"
            "deck.save('outputs/extended.pptx', preview=False)\n"
        )
        self.assertEqual(result["exit_code"], 0, result["stderr"])
        self.assertIn("slides 2", result["stdout"])
        self.assertIn("outputs/extended.pptx", outputs(result))

    def test_inventory_and_preconditioned_replacement(self):
        result = run(
            "from pptx import Presentation\n"
            "from deckkit import Deck, inventory, replace_text\n"
            "deck = Deck(theme='editorial')\n"
            "deck.title_slide('Old title')\n"
            "deck.save('outputs/base.pptx', preview=False)\n"
            "prs = Presentation('outputs/base.pptx')\n"
            "print('slides', len(inventory(prs)))\n"
            "print('replaced', replace_text(prs.slides[0], 'Old title', "
            "'New title', expected=1))\n"
            "prs.save('outputs/edited.pptx')\n"
            "try:\n"
            "    replace_text(prs.slides[0], 'missing', 'x', expected=1)\n"
            "except ValueError:\n"
            "    print('precondition ok')\n"
        )
        self.assertEqual(result["exit_code"], 0, result["stderr"])
        self.assertIn("slides 1", result["stdout"])
        self.assertIn("replaced 1", result["stdout"])
        self.assertIn("precondition ok", result["stdout"])
        files = outputs(result)
        self.assertIn("outputs/edited.pptx", files)


class HttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.TOKEN = "test-token"
        server.INFO = {"tier": "slim"}
        cls.http = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.http.server_address[1]
        threading.Thread(target=cls.http.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()

    def request(self, path, body=None, token="test-token"):
        request = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{path}",
            data=None if body is None else json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.status, json.loads(response.read())
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read())

    def test_health(self):
        self.assertEqual(self.request("/healthz"), (200, {"status": "ok", "tier": "slim"}))

    def test_requires_the_token(self):
        self.assertEqual(self.request("/run", {"code": "1"}, token="wrong")[0], 401)

    def test_runs_over_http(self):
        status, body = self.request("/run", {"code": "print(6 * 7)"})
        self.assertEqual((status, body["stdout"]), (200, "42\n"))
        self.assertEqual(self.request("/run", {"code": ""})[0], 400)
        self.assertEqual(self.request("/missing", {"code": "1"})[0], 404)


if __name__ == "__main__":
    unittest.main()
