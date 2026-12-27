"""Text measurement with real font metrics.

python-pptx writes coordinates but never measures text. A deck that looks fine
in code can still overflow when PowerPoint draws it. These helpers measure with
the same fonts LibreOffice uses, so layouts can be fitted before they are saved.
"""

from __future__ import annotations

import subprocess
from functools import lru_cache
from pathlib import Path

from PIL import ImageFont

# Office fonts are mapped to their metric-compatible substitutes. A deck keeps
# "Calibri" and "Cambria" so it looks native in PowerPoint, while the sandbox
# measures and renders with Carlito and Caladea.
FAMILIES = {
    "calibri light": ("Carlito", "LiberationSans", "DejaVuSans"),
    "calibri": ("Carlito", "LiberationSans", "DejaVuSans"),
    "cambria": ("Caladea", "LiberationSerif", "DejaVuSerif"),
    "arial": ("LiberationSans", "DejaVuSans"),
    "helvetica": ("LiberationSans", "DejaVuSans"),
    "georgia": ("LiberationSerif", "DejaVuSerif"),
    "times new roman": ("LiberationSerif", "DejaVuSerif"),
    "liberation sans": ("LiberationSans",),
    "liberation serif": ("LiberationSerif",),
    "dejavu sans": ("DejaVuSans",),
    "dejavu serif": ("DejaVuSerif",),
}

FONT_DIRS = (
    Path("/usr/share/fonts/truetype/crosextra"),
    Path("/usr/share/fonts/truetype/liberation"),
    Path("/usr/share/fonts/truetype/dejavu"),
    Path("/usr/share/fonts/truetype/noto"),
    Path("/usr/share/fonts"),
)

SUFFIXES = {
    (False, False): ("Regular", "regular", ""),
    (True, False): ("Bold", "bold", "-Bold"),
    (False, True): ("Italic", "italic", "-Italic", "Oblique", "-Oblique"),
    (True, True): ("BoldItalic", "bolditalic", "-BoldItalic", "BoldOblique", "-BoldOblique"),
}


def _candidate_files(family: str, bold: bool, italic: bool) -> list[str]:
    names = []
    for base in FAMILIES.get(family.lower(), (family, "DejaVuSans")):
        for suffix in SUFFIXES[(bold, italic)]:
            for separator in ("-", ""):
                names.append(f"{base}{separator}{suffix}.ttf" if suffix else f"{base}.ttf")
    return names


@lru_cache(maxsize=256)
def font_path(family: str, bold: bool = False, italic: bool = False) -> str | None:
    """Return a local font file for a family and style, or None."""
    for name in _candidate_files(family, bold, italic):
        for directory in FONT_DIRS:
            path = directory / name
            if path.is_file():
                return str(path)
    # fontconfig knows about substitutions and less common file names.
    query = f"{family}:style={'Bold' if bold else 'Regular'}"
    try:
        result = subprocess.run(
            ["fc-match", "-f", "%{file}", query],
            capture_output=True,
            text=True,
            timeout=4,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    path = result.stdout.strip()
    return path if path and Path(path).is_file() else None


@lru_cache(maxsize=512)
def _font(family: str, bold: bool, italic: bool) -> ImageFont.FreeTypeFont | None:
    path = font_path(family, bold, italic)
    if not path:
        return None
    try:
        return ImageFont.truetype(path, 200)
    except OSError:
        return None


def text_width(
    text: str, family: str, size: float, bold: bool = False, italic: bool = False
) -> float:
    """Return the width of one line in inches at ``size`` points."""
    font = _font(family, bold, italic)
    if font is None:
        return len(text) * size * 0.52 / 72
    return font.getlength(text) * (size / 200) / 72


def wrap(
    text: str,
    family: str,
    size: float,
    width: float,
    bold: bool = False,
    italic: bool = False,
) -> list[str]:
    """Wrap text to ``width`` inches, keeping explicit line breaks."""
    lines: list[str] = []
    for paragraph in str(text).split("\n"):
        words = paragraph.split()
        if not words:
            lines.append("")
            continue
        current = words[0]
        for word in words[1:]:
            candidate = f"{current} {word}"
            if text_width(candidate, family, size, bold, italic) <= width:
                current = candidate
                continue
            lines.append(current)
            current = word
        lines.append(current)
    # A single word can still be wider than the box: break it by characters.
    result: list[str] = []
    for line in lines:
        while text_width(line, family, size, bold, italic) > width and len(line) > 1:
            cut = len(line) - 1
            while cut > 1 and text_width(line[:cut], family, size, bold, italic) > width:
                cut -= 1
            result.append(line[:cut])
            line = line[cut:]
        result.append(line)
    return result


def fit(
    text: str,
    family: str,
    width: float,
    height: float,
    max_size: float,
    min_size: float = 11,
    bold: bool = False,
    italic: bool = False,
    line_spacing: float = 1.12,
) -> tuple[float, list[str]]:
    """Pick the largest integer point size whose wrapped text fits the box."""
    start = int(round(max_size))
    stop = max(8, int(round(min_size)))
    for size in range(start, stop - 1, -1):
        lines = wrap(text, family, size, width, bold, italic)
        if len(lines) * size * line_spacing / 72 <= height:
            return float(size), lines
    return float(stop), wrap(text, family, stop, width, bold, italic)


def line_count(text: str, family: str, size: float, width: float, bold: bool = False) -> int:
    """Return how many lines ``text`` needs at a fixed size."""
    return len(wrap(text, family, size, width, bold))
