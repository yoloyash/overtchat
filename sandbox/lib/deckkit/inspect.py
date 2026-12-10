"""Read and patch existing decks without guessing at shape positions.

Editing a deck the model cannot see is the main source of broken slides. The
inventory gives it a stable map; ``replace_text`` changes text while keeping
run formatting and can refuse to write when the expected match is absent.
"""

from __future__ import annotations

from typing import Iterator

from pptx.enum.shapes import MSO_SHAPE_TYPE


def _walk(shapes) -> Iterator:
    for shape in shapes:
        yield shape
        if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from _walk(shape.shapes)


def _box(shape) -> dict | None:
    if shape.left is None or shape.top is None or shape.width is None or shape.height is None:
        return None
    return {
        "x": round(shape.left / 914400, 3),
        "y": round(shape.top / 914400, 3),
        "w": round(shape.width / 914400, 3),
        "h": round(shape.height / 914400, 3),
    }


def _describe(shape) -> dict:
    info: dict = {
        "id": shape.shape_id,
        "name": shape.name,
        "type": str(shape.shape_type),
    }
    box = _box(shape)
    if box:
        info["box"] = box
    if shape.is_placeholder:
        try:
            info["placeholder"] = {
                "idx": shape.placeholder_format.idx,
                "type": str(shape.placeholder_format.type),
            }
        except (AttributeError, ValueError):
            pass
    if shape.has_text_frame:
        info["text"] = shape.text[:400]
        sizes = sorted(
            {
                round(run.font.size.pt, 1)
                for paragraph in shape.text_frame.paragraphs
                for run in paragraph.runs
                if run.font.size is not None
            }
        )
        if sizes:
            info["font_sizes"] = sizes
    if getattr(shape, "has_table", False) and shape.has_table:
        info["table"] = {"rows": len(shape.table.rows), "columns": len(shape.table.columns)}
    if getattr(shape, "has_chart", False) and shape.has_chart:
        info["chart"] = str(shape.chart.chart_type)
    if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
        try:
            info["picture"] = {
                "content_type": shape.image.content_type,
                "size": list(shape.image.size),
            }
        except (AttributeError, ValueError):
            pass
    return info


def inventory(prs) -> list[dict]:
    """Return a JSON-serializable map of every slide and shape."""
    result = []
    for index, slide in enumerate(prs.slides, start=1):
        entry = {
            "slide": index,
            "shapes": [_describe(shape) for shape in _walk(slide.shapes)],
        }
        if slide.has_notes_slide:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                entry["notes"] = notes
        result.append(entry)
    return result


def _replace_in_paragraph(paragraph, find: str, replace: str) -> int:
    for run in paragraph.runs:
        if find in run.text:
            run.text = run.text.replace(find, replace)
            return 1
    if find not in paragraph.text:
        return 0
    runs = paragraph.runs
    if not runs:
        return 0
    # The match spans runs. Keep the first run's formatting and clear the rest;
    # this is the only way to guarantee every occurrence changes.
    runs[0].text = paragraph.text.replace(find, replace)
    for run in runs[1:]:
        run.text = ""
    return 1


def _replace_in_frame(frame, find: str, replace: str) -> int:
    return sum(_replace_in_paragraph(p, find, replace) for p in frame.paragraphs)


def replace_text(slide, find: str, replace: str, expected: int | None = None) -> int:
    """Replace text in a slide, its tables and its notes.

    ``expected`` turns the edit into a precondition: a different count raises
    ``ValueError`` and the caller can retry against the real text.
    """
    if not find:
        raise ValueError("find must not be empty")
    count = 0
    for shape in _walk(slide.shapes):
        if shape.has_text_frame:
            count += _replace_in_frame(shape.text_frame, find, replace)
        if getattr(shape, "has_table", False) and shape.has_table:
            for row in shape.table.rows:
                for cell in row.cells:
                    count += _replace_in_frame(cell.text_frame, find, replace)
    if slide.has_notes_slide:
        count += _replace_in_frame(slide.notes_slide.notes_text_frame, find, replace)
    if expected is not None and count != expected:
        raise ValueError(
            f"expected {expected} match(es) for {find!r}, found {count}; "
            "read inventory() and retry"
        )
    return count


def slide_text(slide) -> str:
    """Return the visible text of one slide, for a quick readback."""
    parts = []
    for shape in _walk(slide.shapes):
        if shape.has_text_frame and shape.text.strip():
            parts.append(shape.text.strip())
    return "\n".join(parts)
