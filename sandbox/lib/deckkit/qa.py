"""Layout checks and a rendered preview contact sheet.

The model is good at seeing that a slide is crowded; these checks catch the
mechanical failures before the model looks at the preview: text outside the
canvas, text that overflows its box, overlapping text boxes, tiny type and too
many lines.
"""

from __future__ import annotations

import math
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from pptx.enum.text import MSO_AUTO_SIZE

from .measure import wrap

EMU_PER_INCH = 914400


def _inches(value) -> float:
    return value / EMU_PER_INCH


def _overlap(
    first: tuple[float, float, float, float], second: tuple[float, float, float, float]
) -> float:
    x1, y1, w1, h1 = first
    x2, y2, w2, h2 = second
    left = max(x1, x2)
    top = max(y1, y2)
    right = min(x1 + w1, x2 + w2)
    bottom = min(y1 + h1, y2 + h2)
    return max(0.0, right - left) * max(0.0, bottom - top)


def _wrapped_text_overflow(frame, width: float, height: float) -> bool:
    """Estimate overflow for horizontal, wrapped text with explicit fonts."""
    if not frame.word_wrap or frame.auto_size in (
        MSO_AUTO_SIZE.SHAPE_TO_FIT_TEXT,
        MSO_AUTO_SIZE.TEXT_TO_FIT_SHAPE,
    ):
        return False
    if frame._bodyPr.get("vert", "horz") != "horz":
        return False  # Vertical text wraps along the box height instead.
    available_width = width - _inches(frame.margin_left + frame.margin_right)
    available_height = height - _inches(frame.margin_top + frame.margin_bottom)
    if available_width <= 0 or available_height <= 0:
        return False

    required = 0.0
    for paragraph in frame.paragraphs:
        if not paragraph.text.strip():
            return False  # Empty paragraphs can inherit their line heights.
        fonts = {
            (run.font.name, run.font.size or paragraph.font.size, run.font.bold, run.font.italic)
            for run in paragraph.runs
            if run.text
        }
        if len(fonts) != 1:
            return False  # Mixed or unavailable font metrics are ambiguous.
        family, size, bold, italic = fonts.pop()
        family = family or paragraph.font.name
        if not family or not size:
            return False
        if len(paragraph.text) > 4000:
            return True  # A wall of text this long is flagged without measuring it.
        lines = wrap(
            paragraph.text.replace("\v", "\n"), family, size.pt, available_width,
            bool(bold), bool(italic),
        )
        spacing = paragraph.line_spacing
        line_height = _inches(spacing) if isinstance(spacing, int) else size.pt * (spacing or 1.0) / 72
        required += len(lines) * line_height
        required += _inches((paragraph.space_before or 0) + (paragraph.space_after or 0))
    # Allow for differences between the sandbox fonts and PowerPoint's metrics.
    return required > available_height + 0.04


def check(prs) -> list[dict]:
    """Return mechanical layout issues for a presentation."""
    issues: list[dict] = []
    width = _inches(prs.slide_width)
    height = _inches(prs.slide_height)
    for slide_index, slide in enumerate(prs.slides, start=1):
        text_shapes: list[tuple[str, tuple[float, float, float, float]]] = []
        for shape in slide.shapes:
            if (
                shape.left is None
                or shape.top is None
                or shape.width is None
                or shape.height is None
            ):
                continue
            box = (
                _inches(shape.left),
                _inches(shape.top),
                _inches(shape.width),
                _inches(shape.height),
            )
            x, y, w, h = box
            if x < -0.05 or y < -0.05 or x + w > width + 0.05 or y + h > height + 0.05:
                issues.append(
                    {
                        "slide": slide_index,
                        "kind": "off-slide",
                        "shape": shape.name,
                        "message": f"shape {shape.name!r} extends outside the slide",
                    }
                )
            if not shape.has_text_frame:
                continue
            text = shape.text.strip()
            if not text:
                continue
            text_shapes.append((shape.name, box))
            if _wrapped_text_overflow(shape.text_frame, w, h):
                issues.append(
                    {
                        "slide": slide_index,
                        "kind": "text-overflow",
                        "shape": shape.name,
                        "message": f"wrapped text may not fit in {shape.name!r}; shorten it or enlarge the box",
                    }
                )
            paragraphs = [p for p in shape.text_frame.paragraphs if p.text.strip()]
            if len(paragraphs) > 7:
                issues.append(
                    {
                        "slide": slide_index,
                        "kind": "dense-text",
                        "shape": shape.name,
                        "message": f"{len(paragraphs)} lines in {shape.name!r}; split or shorten",
                    }
                )
            for paragraph in paragraphs:
                for run in paragraph.runs:
                    size = run.font.size
                    if size is not None and size.pt < 8:
                        issues.append(
                            {
                                "slide": slide_index,
                                "kind": "small-text",
                                "shape": shape.name,
                                "message": (
                                    f"{size.pt:g} pt text in {shape.name!r}; "
                                    "use at least 8 pt"
                                ),
                            }
                        )
                        break
        for first in range(len(text_shapes)):
            for second in range(first + 1, len(text_shapes)):
                name_a, box_a = text_shapes[first]
                name_b, box_b = text_shapes[second]
                area_a = box_a[2] * box_a[3]
                area_b = box_b[2] * box_b[3]
                if min(area_a, area_b) <= 0:
                    continue
                if _overlap(box_a, box_b) > 0.35 * min(area_a, area_b):
                    issues.append(
                        {
                            "slide": slide_index,
                            "kind": "overlap",
                            "shape": f"{name_a} / {name_b}",
                            "message": f"text boxes {name_a!r} and {name_b!r} overlap",
                        }
                    )
    return issues


def _natural_key(path: Path) -> tuple[int, str]:
    digits = "".join(character for character in path.stem if character.isdigit())
    return (int(digits) if digits else 0, path.name)


def _label_font(size: int = 18):
    for candidate in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if Path(candidate).is_file():
            try:
                return ImageFont.truetype(candidate, size)
            except OSError:
                pass
    return ImageFont.load_default()


def contact_sheet(images: list[Path], target: str | Path, columns: int = 2) -> Path:
    """Tile slide images into one labelled PNG and return its path."""
    width = 720 if columns <= 2 else 560
    gap = 14
    padding = 18
    label_height = 30
    tiles = []
    for index, image_path in enumerate(images, start=1):
        image = Image.open(image_path).convert("RGB")
        height = max(1, round(image.height * width / image.width))
        image = image.resize((width, height), Image.LANCZOS)
        tile = Image.new("RGB", (width, height + label_height), "#111111")
        tile.paste(image, (0, label_height))
        draw = ImageDraw.Draw(tile)
        draw.text((10, 5), f"{index}", fill="#FFFFFF", font=_label_font())
        tiles.append(tile)
    if not tiles:
        raise ValueError("no slide images to place on the contact sheet")
    columns = max(1, min(columns, len(tiles)))
    rows = math.ceil(len(tiles) / columns)
    tile_width = max(tile.width for tile in tiles)
    tile_height = max(tile.height for tile in tiles)
    sheet = Image.new(
        "RGB",
        (
            padding * 2 + columns * tile_width + (columns - 1) * gap,
            padding * 2 + rows * tile_height + (rows - 1) * gap,
        ),
        "#E7E5E4",
    )
    for index, tile in enumerate(tiles):
        row, column = divmod(index, columns)
        sheet.paste(
            tile,
            (
                padding + column * (tile_width + gap),
                padding + row * (tile_height + gap),
            ),
        )
    output = Path(target)
    output.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(output, format="PNG", optimize=True)
    return output


def preview(
    pptx_path: str | Path, target: str | Path, dpi: int = 110, columns: int = 2
) -> Path | None:
    """Render a deck with LibreOffice and tile the pages into ``target``."""
    source = Path(pptx_path)
    if not shutil.which("soffice") or not shutil.which("pdftoppm"):
        return None
    with tempfile.TemporaryDirectory(prefix="deck-render-") as directory:
        work = Path(directory)
        environment = os.environ.copy()
        environment["HOME"] = directory
        environment["TMPDIR"] = directory
        result = subprocess.run(
            [
                "soffice",
                "--headless",
                "--norestore",
                f"-env:UserInstallation=file://{work / 'profile'}",
                "--convert-to",
                "pdf",
                "--outdir",
                str(work),
                str(source),
            ],
            capture_output=True,
            timeout=90,
            check=False,
            env=environment,
        )
        pdf = work / f"{source.stem}.pdf"
        if result.returncode != 0 or not pdf.is_file():
            return None
        subprocess.run(
            ["pdftoppm", "-png", "-r", str(dpi), str(pdf), str(work / "slide")],
            capture_output=True,
            timeout=90,
            check=False,
            env=environment,
        )
        images = sorted(work.glob("slide-*.png"), key=_natural_key)
        if not images:
            return None
        return contact_sheet(images, target, columns=columns)
