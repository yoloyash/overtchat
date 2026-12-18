"""A small, opinionated slide builder on top of python-pptx.

The model supplies content and a page archetype; this module owns the grid,
type scale, fitting and PowerPoint details. Decks stay editable because every
element is a native text box, shape, table or chart.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Sequence

from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION, XL_MARKER_STYLE
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, MSO_AUTO_SIZE, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

from .icons import icon_png
from .measure import fit, wrap
from .theme import Theme, apply_to, from_presentation, get

SLIDE_WIDTH = 13.333
SLIDE_HEIGHT = 7.5
MARGIN = 0.72
CONTENT_W = SLIDE_WIDTH - 2 * MARGIN
BODY_TOP = 1.95
FOOTER_Y = 7.08

CHART_TYPES = {
    "column": XL_CHART_TYPE.COLUMN_CLUSTERED,
    "bar": XL_CHART_TYPE.BAR_CLUSTERED,
    "line": XL_CHART_TYPE.LINE_MARKERS,
    "area": XL_CHART_TYPE.AREA,
    "pie": XL_CHART_TYPE.PIE,
    "doughnut": XL_CHART_TYPE.DOUGHNUT,
}


def clear_slides(prs) -> None:
    """Remove every slide while keeping the masters, layouts and theme."""
    sld_id_list = prs.slides._sldIdLst
    for sld_id in list(sld_id_list):
        r_id = sld_id.rId
        prs.part.drop_rel(r_id)
        sld_id_list.remove(sld_id)


def delete_slide(prs, index: int) -> None:
    """Remove one slide by zero-based index."""
    sld_id = list(prs.slides._sldIdLst)[index]
    r_id = sld_id.rId
    prs.part.drop_rel(r_id)
    prs.slides._sldIdLst.remove(sld_id)


class Deck:
    """Build a 16:9 deck with one of the bundled themes."""

    def __init__(
        self,
        theme: str = "swiss",
        template: str | Path | None = None,
        footer: str | None = None,
        append: bool = False,
    ) -> None:
        self.warnings: list[str] = []
        if template:
            self.prs = Presentation(str(template))
            self.theme = from_presentation(self.prs)
            if append:
                ratio = self.prs.slide_width / self.prs.slide_height
                if abs(ratio - SLIDE_WIDTH / SLIDE_HEIGHT) > 0.03:
                    raise ValueError(
                        "append requires a 16:9 deck; rebuild with template= instead"
                    )
            else:
                clear_slides(self.prs)
                self.prs.slide_width = Inches(SLIDE_WIDTH)
                self.prs.slide_height = Inches(SLIDE_HEIGHT)
            # Keep the template's theme part untouched; it is the brand.
        else:
            self.prs = Presentation()
            self.theme = get(theme)
            self.prs.slide_width = Inches(SLIDE_WIDTH)
            self.prs.slide_height = Inches(SLIDE_HEIGHT)
            apply_to(self.prs, self.theme)
        self.footer = footer
        self._page = len(self.prs.slides) if append else 0
        self._last = self.prs.slides[-1] if append and len(self.prs.slides) else None
        self._blank = self._find_blank_layout()

    # -- foundation -------------------------------------------------------

    def _find_blank_layout(self):
        layouts = list(self.prs.slide_layouts)
        for layout in layouts:
            if layout.name.strip().lower() == "blank":
                return layout
        return min(layouts, key=lambda layout: len(layout.placeholders))

    def _warn(self, message: str) -> None:
        self.warnings.append(message)

    def _new_slide(self):
        slide = self.prs.slides.add_slide(self._blank)
        self._rect(slide, 0, 0, SLIDE_WIDTH, SLIDE_HEIGHT, self.theme.background)
        self._page += 1
        self._last = slide
        return slide

    def _rect(
        self,
        slide,
        x: float,
        y: float,
        w: float,
        h: float,
        fill: RGBColor | None,
        line: RGBColor | None = None,
        radius: bool = False,
    ):
        kind = MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE
        shape = slide.shapes.add_shape(kind, Inches(x), Inches(y), Inches(w), Inches(h))
        shape.shadow.inherit = False
        if fill is None:
            shape.fill.background()
        else:
            shape.fill.solid()
            shape.fill.fore_color.rgb = fill
        if line is None:
            shape.line.fill.background()
        else:
            shape.line.color.rgb = line
            shape.line.width = Pt(1)
        if radius:
            try:
                shape.adjustments[0] = 0.08
            except (IndexError, ValueError):
                pass
        return shape

    def _line(self, slide, x1: float, y1: float, x2: float, y2: float, color, width: float = 1.25):
        line = slide.shapes.add_connector(
            MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2)
        )
        line.line.color.rgb = color
        line.line.width = Pt(width)
        return line

    def _text(
        self,
        slide,
        x: float,
        y: float,
        w: float,
        h: float,
        text: str | Sequence[str],
        *,
        size: float,
        font: str | None = None,
        color: RGBColor | None = None,
        bold: bool = False,
        italic: bool = False,
        align=PP_ALIGN.LEFT,
        anchor=MSO_ANCHOR.TOP,
        line_spacing: float = 1.12,
        space_after: float = 0,
    ):
        box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
        frame = box.text_frame
        frame.word_wrap = True
        frame.auto_size = MSO_AUTO_SIZE.NONE
        frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = 0
        frame.vertical_anchor = anchor
        paragraphs = [text] if isinstance(text, str) else list(text)
        for index, value in enumerate(paragraphs):
            paragraph = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
            paragraph.alignment = align
            paragraph.line_spacing = line_spacing
            paragraph.space_before = Pt(0)
            paragraph.space_after = Pt(space_after)
            run = paragraph.add_run()
            run.text = str(value)
            run.font.name = font or self.theme.body_font
            run.font.size = Pt(size)
            run.font.bold = bold
            run.font.italic = italic
            run.font.color.rgb = color or self.theme.text
        return box

    def _fit_block(
        self,
        slide,
        text: str,
        x: float,
        y: float,
        w: float,
        h: float,
        max_size: float,
        *,
        min_size: float = 11,
        bold: bool = False,
        italic: bool = False,
        font: str | None = None,
        color: RGBColor | None = None,
        line_spacing: float = 1.14,
        align=PP_ALIGN.LEFT,
        anchor=MSO_ANCHOR.TOP,
    ) -> tuple[float, list[str]]:
        family = font or self.theme.body_font
        size, lines = fit(
            text, family, w, h, max_size, min_size, bold, italic, line_spacing
        )
        self._text(
            slide,
            x,
            y,
            w,
            h,
            lines,
            size=size,
            font=family,
            color=color,
            bold=bold,
            italic=italic,
            align=align,
            anchor=anchor,
            line_spacing=line_spacing,
        )
        return size, lines

    def _header(self, slide, title: str, kicker: str | None = None) -> float:
        top = 0.55
        if kicker:
            self._text(
                slide,
                MARGIN,
                top,
                CONTENT_W,
                0.24,
                kicker.upper(),
                size=10,
                color=self.theme.accent,
                bold=True,
            )
            top = 0.84
        size, lines = fit(
            title,
            self.theme.heading_font,
            CONTENT_W - 0.1,
            1.0,
            30,
            20,
            bold=True,
            line_spacing=1.05,
        )
        if len(lines) > 2:
            self._warn(f"slide {self._page}: title needs {len(lines)} lines; shorten it")
        self._text(
            slide,
            MARGIN,
            top,
            CONTENT_W,
            1.0,
            lines,
            size=size,
            font=self.theme.heading_font,
            color=self.theme.text,
            bold=True,
            line_spacing=1.05,
        )
        self._rect(slide, MARGIN, 1.72, 1.4, 0.045, self.theme.accent)
        return BODY_TOP

    def _footer(self, slide, source: str | None = None, color: RGBColor | None = None) -> None:
        ink = color or self.theme.muted
        if self.footer:
            self._text(slide, MARGIN, FOOTER_Y, 7.4, 0.2, self.footer, size=9, color=ink)
        if source:
            self._text(
                slide,
                8.0,
                FOOTER_Y,
                3.9,
                0.2,
                source,
                size=9,
                color=ink,
                align=PP_ALIGN.RIGHT,
            )
        self._text(
            slide,
            SLIDE_WIDTH - MARGIN - 0.6,
            FOOTER_Y,
            0.6,
            0.2,
            str(self._page),
            size=9,
            color=ink,
            align=PP_ALIGN.RIGHT,
        )

    def notes(self, text: str | None) -> None:
        """Attach speaker notes to the slide just added."""
        if text and self._last is not None:
            self._last.notes_slide.notes_text_frame.text = str(text)

    # -- archetypes -------------------------------------------------------

    def title_slide(
        self,
        title: str,
        subtitle: str | None = None,
        kicker: str | None = None,
        note: str | None = None,
    ):
        slide = self._new_slide()
        self._rect(slide, MARGIN, 1.42, 0.1, 2.6, self.theme.accent)
        if kicker:
            self._text(
                slide,
                MARGIN + 0.32,
                1.42,
                10.8,
                0.26,
                kicker.upper(),
                size=10,
                color=self.theme.accent,
                bold=True,
            )
        size, lines = fit(
            title,
            self.theme.heading_font,
            11.2,
            2.3,
            44,
            26,
            bold=True,
            line_spacing=1.02,
        )
        self._text(
            slide,
            MARGIN + 0.32,
            1.8,
            11.2,
            2.3,
            lines,
            size=size,
            font=self.theme.heading_font,
            color=self.theme.text,
            bold=True,
            line_spacing=1.02,
        )
        if subtitle:
            self._fit_block(
                slide,
                subtitle,
                MARGIN + 0.32,
                4.12,
                10.6,
                1.0,
                19,
                min_size=14,
                color=self.theme.muted,
            )
        self._footer(slide)
        self.notes(note)
        return slide

    def section(
        self,
        number: int | str,
        title: str,
        subtitle: str | None = None,
        note: str | None = None,
    ):
        slide = self._new_slide()
        self._rect(slide, 0, 0, SLIDE_WIDTH, SLIDE_HEIGHT, self.theme.deep)
        self._text(
            slide,
            MARGIN,
            2.0,
            1.7,
            1.7,
            str(number).zfill(2),
            size=96,
            font=self.theme.heading_font,
            color=self.theme.accent,
            bold=True,
        )
        size, lines = fit(
            title,
            self.theme.heading_font,
            9.7,
            2.3,
            36,
            24,
            bold=True,
            line_spacing=1.03,
        )
        self._text(
            slide,
            2.42,
            2.2,
            9.8,
            2.4,
            lines,
            size=size,
            font=self.theme.heading_font,
            color=self.theme.on_deep,
            bold=True,
            line_spacing=1.03,
        )
        if subtitle:
            self._fit_block(
                slide,
                subtitle,
                2.42,
                4.75,
                9.4,
                0.9,
                16,
                min_size=12,
                color=self.theme.on_deep_muted,
            )
        self._footer(slide, color=self.theme.on_deep_muted)
        self.notes(note)
        return slide

    def statement(
        self,
        title: str,
        kicker: str | None = None,
        source: str | None = None,
        note: str | None = None,
    ):
        slide = self._new_slide()
        self._rect(slide, MARGIN, 1.55, 0.1, 3.7, self.theme.accent)
        if kicker:
            self._text(
                slide,
                MARGIN + 0.32,
                1.5,
                10.8,
                0.24,
                kicker.upper(),
                size=10,
                color=self.theme.accent,
                bold=True,
            )
        self._fit_block(
            slide,
            title,
            MARGIN + 0.32,
            1.9,
            11.2,
            4.1,
            34,
            min_size=22,
            font=self.theme.heading_font,
            color=self.theme.text,
            line_spacing=1.1,
        )
        self._footer(slide, source)
        self.notes(note)
        return slide

    def bullets(
        self,
        title: str,
        items: Sequence[str],
        takeaway: str | None = None,
        kicker: str | None = None,
        source: str | None = None,
        note: str | None = None,
    ):
        slide = self._new_slide()
        top = self._header(slide, title, kicker)
        items = [str(item) for item in items]
        if len(items) > 6:
            self._warn(f"slide {self._page}: {len(items)} bullets; use at most six")
        available = (6.02 if takeaway else 6.78) - top
        size = 12
        for candidate in range(19, 11, -1):
            total = 0.0
            for item in items:
                lines = wrap(item, self.theme.body_font, candidate, CONTENT_W - 0.35)
                total += len(lines) * candidate * 1.2 / 72 + 0.2
            if total <= available:
                size = candidate
                break
        y = top + 0.02
        for item in items:
            lines = wrap(item, self.theme.body_font, size, CONTENT_W - 0.35)
            height = len(lines) * size * 1.2 / 72
            self._rect(slide, MARGIN, y + 0.1, 0.08, 0.08, self.theme.accent)
            self._text(
                slide,
                MARGIN + 0.3,
                y,
                CONTENT_W - 0.3,
                height + 0.14,
                lines,
                size=size,
                color=self.theme.text,
                line_spacing=1.2,
            )
            y += height + 0.2
        if y > 6.85:
            self._warn(f"slide {self._page}: bullets overflow; shorten the text")
        if takeaway:
            self._rect(slide, MARGIN, 6.18, CONTENT_W, 0.62, self.theme.surface)
            self._rect(slide, MARGIN, 6.18, 0.06, 0.62, self.theme.accent)
            self._fit_block(
                slide,
                takeaway,
                MARGIN + 0.24,
                6.27,
                CONTENT_W - 0.45,
                0.42,
                14,
                min_size=11,
                bold=True,
                color=self.theme.text,
            )
        self._footer(slide, source)
        self.notes(note)
        return slide

    def cards(
        self,
        title: str,
        cards: Sequence[dict],
        columns: int = 3,
        kicker: str | None = None,
        note: str | None = None,
    ):
        slide = self._new_slide()
        top = self._header(slide, title, kicker)
        columns = max(1, min(4, int(columns)))
        cards = list(cards)
        if len(cards) > columns * 2:
            self._warn(f"slide {self._page}: split more than {columns * 2} cards across slides")
        cards = cards[: columns * 2]
        gap = 0.22
        width = (CONTENT_W - gap * (columns - 1)) / columns
        two_rows = len(cards) > columns
        height = (FOOTER_Y - top - gap - 0.25) / 2 if two_rows else 3.4
        title_height = 0.75 if two_rows else 0.95
        body_top = 0.62 + title_height + 0.07 if two_rows else 1.6
        title_size = 18 if columns <= 3 else 15
        body_size = 13 if columns <= 3 else 11
        for index, card in enumerate(cards):
            row, column = divmod(index, columns)
            x = MARGIN + column * (width + gap)
            y = top + row * (height + gap)
            self._rect(slide, x, y, width, height, self.theme.surface)
            self._rect(slide, x, y, 0.06, height, self.theme.accent)
            icon = card.get("icon")
            if icon:
                slide.shapes.add_picture(
                    icon_png(icon, f"#{self.theme.accent}"),
                    Inches(x + width - 0.53),
                    Inches(y + 0.23),
                    height=Inches(0.28),
                )
            marker = str(card.get("kicker") or f"{index + 1:02d}")
            self._text(
                slide,
                x + 0.26,
                y + 0.26,
                width - (0.85 if icon else 0.5),
                0.24,
                marker.upper(),
                size=10,
                color=self.theme.accent,
                bold=True,
            )
            self._fit_block(
                slide,
                str(card.get("title", "")),
                x + 0.26,
                y + 0.62,
                width - 0.5,
                title_height,
                title_size,
                min_size=13,
                bold=True,
                font=self.theme.heading_font,
                color=self.theme.text,
                line_spacing=1.1,
            )
            body = str(card.get("body", ""))
            if body:
                used, lines = self._fit_block(
                    slide,
                    body,
                    x + 0.26,
                    y + body_top,
                    width - 0.5,
                    height - body_top - 0.25,
                    body_size,
                    min_size=10,
                    color=self.theme.muted,
                    line_spacing=1.2,
                )
                if used <= 10 and len(lines) > 4:
                    self._warn(f"slide {self._page}: card text is dense; shorten it")
        self._footer(slide)
        self.notes(note)
        return slide

    def metrics(
        self,
        title: str,
        metrics: Sequence[dict],
        note: str | None = None,
        kicker: str | None = None,
        source: str | None = None,
    ):
        slide = self._new_slide()
        top = self._header(slide, title, kicker)
        metrics = list(metrics)
        if not 2 <= len(metrics) <= 4:
            self._warn(f"slide {self._page}: use two to four metrics")
        metrics = metrics[:4]
        gap = 0.22
        count = max(1, len(metrics))
        width = (CONTENT_W - gap * (count - 1)) / count
        height = 2.55
        for index, metric in enumerate(metrics):
            x = MARGIN + index * (width + gap)
            self._rect(slide, x, top, width, height, self.theme.surface)
            self._rect(slide, x, top, width, 0.05, self.theme.accent)
            self._fit_block(
                slide,
                str(metric.get("value", "")),
                x + 0.24,
                top + 0.28,
                width - 0.48,
                0.95,
                40,
                min_size=24,
                bold=True,
                font=self.theme.heading_font,
                color=self.theme.primary if self.theme.name != "midnight" else self.theme.accent,
                line_spacing=1.0,
            )
            self._fit_block(
                slide,
                str(metric.get("label", "")),
                x + 0.24,
                top + 1.35,
                width - 0.48,
                0.5,
                13,
                min_size=10,
                bold=True,
                color=self.theme.text,
            )
            detail = str(metric.get("detail", ""))
            if detail:
                self._fit_block(
                    slide,
                    detail,
                    x + 0.24,
                    top + 1.82,
                    width - 0.48,
                    0.55,
                    11,
                    min_size=9,
                    color=self.theme.muted,
                    line_spacing=1.15,
                )
        if note:
            self._fit_block(
                slide,
                note,
                MARGIN,
                top + height + 0.35,
                CONTENT_W,
                0.8,
                13,
                min_size=10,
                color=self.theme.muted,
            )
        self._footer(slide, source)
        self.notes(note)
        return slide

    def compare(
        self,
        title: str,
        left: dict,
        right: dict,
        kicker: str | None = None,
        source: str | None = None,
        note: str | None = None,
    ):
        slide = self._new_slide()
        top = self._header(slide, title, kicker)
        gap = 0.4
        width = (CONTENT_W - gap) / 2
        height = 3.95
        self._line(
            slide,
            MARGIN + width + gap / 2,
            top + 0.2,
            MARGIN + width + gap / 2,
            top + height - 0.2,
            self.theme.line,
        )
        for index, (side, panel) in enumerate((("left", left), ("right", right))):
            x = MARGIN + index * (width + gap)
            self._text(
                slide,
                x,
                top,
                width,
                0.4,
                str(panel.get("title", "")).upper(),
                size=11,
                color=self.theme.accent,
                bold=True,
            )
            y = top + 0.5
            for item in list(panel.get("items", []))[:5]:
                size, lines = fit(
                    str(item),
                    self.theme.body_font,
                    width - 0.3,
                    1.1,
                    14,
                    10,
                    line_spacing=1.18,
                )
                item_height = len(lines) * size * 1.18 / 72
                self._rect(slide, x, y + 0.07, 0.065, 0.065, self.theme.accent)
                self._text(
                    slide,
                    x + 0.24,
                    y,
                    width - 0.24,
                    item_height + 0.1,
                    lines,
                    size=size,
                    color=self.theme.text,
                    line_spacing=1.18,
                )
                y += item_height + 0.15
            if y > top + height:
                self._warn(f"slide {self._page}: {side} column overflows; shorten it")
        self._footer(slide, source)
        self.notes(note)
        return slide

    def timeline(
        self,
        title: str,
        steps: Sequence[dict],
        kicker: str | None = None,
        note: str | None = None,
    ):
        slide = self._new_slide()
        top = self._header(slide, title, kicker)
        steps = list(steps)
        if not 3 <= len(steps) <= 5:
            self._warn(f"slide {self._page}: use three to five timeline steps")
        steps = steps[:5]
        line_y = top + 1.6
        start = MARGIN + 0.6
        end = SLIDE_WIDTH - MARGIN - 0.6
        self._line(slide, start, line_y, end, line_y, self.theme.line, 2)
        spacing = (end - start) / max(1, len(steps) - 1) if len(steps) > 1 else 0
        for index, step in enumerate(steps):
            x = start + index * spacing
            dot = slide.shapes.add_shape(
                MSO_SHAPE.OVAL, Inches(x - 0.09), Inches(line_y - 0.09), Inches(0.18), Inches(0.18)
            )
            dot.fill.solid()
            dot.fill.fore_color.rgb = self.theme.accent
            dot.line.color.rgb = self.theme.background
            dot.line.width = Pt(2)
            box_w = 2.2
            self._text(
                slide,
                x - box_w / 2,
                line_y - 0.5,
                box_w,
                0.25,
                str(step.get("label", f"{index + 1:02d}")).upper(),
                size=10,
                color=self.theme.accent,
                bold=True,
                align=PP_ALIGN.CENTER,
            )
            self._fit_block(
                slide,
                str(step.get("title", "")),
                x - box_w / 2,
                line_y + 0.28,
                box_w,
                0.85,
                15,
                min_size=11,
                bold=True,
                font=self.theme.heading_font,
                color=self.theme.text,
                align=PP_ALIGN.CENTER,
                line_spacing=1.1,
            )
            detail = str(step.get("detail", ""))
            if detail:
                self._fit_block(
                    slide,
                    detail,
                    x - box_w / 2,
                    line_y + 1.08,
                    box_w,
                    1.1,
                    11,
                    min_size=9,
                    color=self.theme.muted,
                    align=PP_ALIGN.CENTER,
                    line_spacing=1.15,
                )
        self._footer(slide)
        self.notes(note)
        return slide

    def quote(
        self,
        text: str,
        author: str | None = None,
        role: str | None = None,
        source: str | None = None,
        kicker: str | None = None,
        note: str | None = None,
    ):
        slide = self._new_slide()
        self._text(
            slide,
            MARGIN,
            0.95,
            1.0,
            1.55,  # The 96 pt mark's line box is taller than the mark itself.
            "“",
            size=96,
            font=self.theme.heading_font,
            color=self.theme.accent,
            bold=True,
        )
        if kicker:
            self._text(
                slide,
                MARGIN + 1.05,
                1.25,
                10.5,
                0.24,
                kicker.upper(),
                size=10,
                color=self.theme.accent,
                bold=True,
            )
        self._fit_block(
            slide,
            text,
            MARGIN + 1.05,
            1.6,
            10.5,
            3.3,
            28,
            min_size=18,
            font=self.theme.heading_font,
            color=self.theme.text,
            italic=True,
            line_spacing=1.14,
        )
        y = 4.95
        if author:
            self._text(
                slide,
                MARGIN + 1.05,
                y,
                9.0,
                0.3,
                author,
                size=14,
                color=self.theme.text,
                bold=True,
            )
            y += 0.34
        if role:
            self._text(slide, MARGIN + 1.05, y, 9.0, 0.3, role, size=12, color=self.theme.muted)
        self._footer(slide, source)
        self.notes(note)
        return slide

    def image(
        self,
        path: str | Path,
        title: str | None = None,
        body: str | None = None,
        side: str = "right",
        caption: str | None = None,
        source: str | None = None,
        note: str | None = None,
    ):
        slide = self._new_slide()
        if side == "full":
            self._picture_fill(slide, path, 0, 0, SLIDE_WIDTH, SLIDE_HEIGHT)
            panel_w = 6.1
            self._rect(slide, 0, 0, panel_w, SLIDE_HEIGHT, self.theme.background)
            self._rect(slide, panel_w, 0, 0.06, SLIDE_HEIGHT, self.theme.accent)
            x = MARGIN
            width = panel_w - 2 * MARGIN
            top = 1.6
            if title:
                self._fit_block(
                    slide,
                    title,
                    x,
                    top,
                    width,
                    2.3,
                    34,
                    min_size=22,
                    bold=True,
                    font=self.theme.heading_font,
                    color=self.theme.text,
                    line_spacing=1.08,
                )
                top += 2.55
            if body:
                self._fit_block(
                    slide, body, x, top, width, 2.0, 15, min_size=11, color=self.theme.muted
                )
        else:
            image_w = 6.6
            image_x = SLIDE_WIDTH - image_w if side == "right" else 0
            self._picture_fill(slide, path, image_x, 0, image_w, SLIDE_HEIGHT)
            text_x = MARGIN if side == "right" else image_w + MARGIN
            text_w = SLIDE_WIDTH - image_w - 2 * MARGIN
            top = 1.1
            if title:
                self._fit_block(
                    slide,
                    title,
                    text_x,
                    top,
                    text_w,
                    2.3,
                    30,
                    min_size=20,
                    bold=True,
                    font=self.theme.heading_font,
                    color=self.theme.text,
                    line_spacing=1.08,
                )
                top += 2.4
            self._rect(slide, text_x, top, 1.2, 0.045, self.theme.accent)
            top += 0.25
            if body:
                self._fit_block(
                    slide,
                    body,
                    text_x,
                    top,
                    text_w,
                    2.4,
                    14,
                    min_size=11,
                    color=self.theme.muted,
                    line_spacing=1.2,
                )
            if caption:
                self._text(
                    slide,
                    image_x + 0.2,
                    FOOTER_Y - 0.3,
                    image_w - 0.4,
                    0.22,
                    caption,
                    size=8,
                    color=self.theme.muted,
                    align=PP_ALIGN.RIGHT if side == "right" else PP_ALIGN.LEFT,
                )
        self._footer(slide, source)
        self.notes(note)
        return slide

    def table(
        self,
        title: str,
        headers: Sequence[str],
        rows: Sequence[Sequence[str]],
        note: str | None = None,
        kicker: str | None = None,
        source: str | None = None,
        col_widths: Sequence[float] | None = None,
    ):
        slide = self._new_slide()
        top = self._header(slide, title, kicker)
        rows = [list(row) for row in rows]
        if len(rows) > 8:
            self._warn(f"slide {self._page}: {len(rows)} table rows; keep at most eight")
        row_height = min(0.48, 4.4 / (len(rows) + 1))
        height = row_height * (len(rows) + 1)
        shape = slide.shapes.add_table(
            len(rows) + 1,
            len(headers),
            Inches(MARGIN),
            Inches(top),
            Inches(CONTENT_W),
            Inches(height),
        )
        table = shape.table
        table.first_row = True
        table.horz_banding = False
        self._plain_table_style(table)
        widths = list(col_widths) if col_widths else [CONTENT_W / len(headers)] * len(headers)
        scale = CONTENT_W / sum(widths)
        for index, width in enumerate(widths):
            table.columns[index].width = Inches(width * scale)
        for row_index in range(len(rows) + 1):
            table.rows[row_index].height = Inches(row_height)
            for col_index, _ in enumerate(headers):
                cell = table.cell(row_index, col_index)
                cell.margin_left = cell.margin_right = Inches(0.12)
                cell.margin_top = cell.margin_bottom = Inches(0.04)
                cell.vertical_anchor = MSO_ANCHOR.MIDDLE
                value = headers[col_index] if row_index == 0 else (
                    rows[row_index - 1][col_index] if col_index < len(rows[row_index - 1]) else ""
                )
                self._fill_cell(
                    cell,
                    str(value),
                    header=row_index == 0,
                    band=row_index % 2 == 0,
                )
        if note:
            self._fit_block(
                slide,
                note,
                MARGIN,
                top + height + 0.22,
                CONTENT_W,
                0.6,
                11,
                min_size=9,
                color=self.theme.muted,
            )
        self._footer(slide, source)
        self.notes(note)
        return slide

    def chart(
        self,
        title: str,
        categories: Sequence[str],
        series: dict[str, Sequence[float]] | Sequence[dict],
        kind: str = "column",
        note: str | None = None,
        kicker: str | None = None,
        source: str | None = None,
        number_format: str = "#,##0",
    ):
        slide = self._new_slide()
        top = self._header(slide, title, kicker)
        data = CategoryChartData()
        data.categories = [str(value) for value in categories]
        if isinstance(series, dict):
            pairs = list(series.items())
        else:
            pairs = [
                (str(item.get("name", f"Series {index + 1}")), item.get("values", []))
                for index, item in enumerate(series)
            ]
        for name, values in pairs:
            data.add_series(str(name), [float(value) for value in values])
        chart_type = CHART_TYPES.get(kind.lower(), XL_CHART_TYPE.COLUMN_CLUSTERED)
        height = 4.45 if not note else 4.05
        graphic = slide.shapes.add_chart(
            chart_type,
            Inches(MARGIN),
            Inches(top),
            Inches(CONTENT_W),
            Inches(height),
            data,
        )
        chart = graphic.chart
        chart.font.name = self.theme.body_font
        chart.font.size = Pt(11)
        chart.font.color.rgb = self.theme.text
        chart.has_title = False
        plot = chart.plots[0]
        plot.vary_by_categories = kind.lower() in ("pie", "doughnut")
        plot.has_data_labels = True
        labels = plot.data_labels
        labels.font.name = self.theme.body_font
        labels.font.size = Pt(11)
        labels.font.bold = True
        labels.font.color.rgb = self.theme.text
        labels.number_format = number_format
        labels.number_format_is_linked = False
        if kind.lower() in ("pie", "doughnut"):
            labels.show_value = False
            labels.show_percentage = True
            labels.show_category_name = False
        if kind.lower() in ("column", "bar"):
            plot.gap_width = 55
            if len(pairs) > 1:
                plot.overlap = -8
        for index, item in enumerate(plot.series):
            color = self.theme.series[index % len(self.theme.series)]
            if kind.lower() == "line":
                item.format.line.color.rgb = color
                item.format.line.width = Pt(2.5)
                item.smooth = False
                item.marker.style = XL_MARKER_STYLE.CIRCLE
                item.marker.size = 7
                item.marker.format.fill.solid()
                item.marker.format.fill.fore_color.rgb = color
                item.marker.format.line.color.rgb = self.theme.background
            else:
                item.format.fill.solid()
                item.format.fill.fore_color.rgb = color
                item.format.line.fill.background()
            if kind.lower() in ("pie", "doughnut"):
                for point_index, point in enumerate(item.points):
                    point.format.fill.solid()
                    point.format.fill.fore_color.rgb = self.theme.series[
                        point_index % len(self.theme.series)
                    ]
                    point.format.line.color.rgb = self.theme.background
        if len(pairs) > 1:
            chart.has_legend = True
            chart.legend.position = XL_LEGEND_POSITION.BOTTOM
            chart.legend.include_in_layout = False
            chart.legend.font.size = Pt(11)
            chart.legend.font.name = self.theme.body_font
            chart.legend.font.color.rgb = self.theme.muted
        else:
            chart.has_legend = False
        chart.value_axis.has_major_gridlines = False
        chart.value_axis.visible = False
        chart.category_axis.format.line.color.rgb = self.theme.line
        chart.category_axis.tick_labels.font.size = Pt(11)
        chart.category_axis.tick_labels.font.name = self.theme.body_font
        chart.category_axis.tick_labels.font.color.rgb = self.theme.muted
        if note:
            self._fit_block(
                slide,
                note,
                MARGIN,
                top + height + 0.18,
                CONTENT_W,
                0.6,
                11,
                min_size=9,
                color=self.theme.muted,
            )
        self._footer(slide, source)
        self.notes(note)
        return slide

    def closing(
        self,
        title: str = "Danke",
        subtitle: str | None = None,
        contact: str | None = None,
        note: str | None = None,
    ):
        slide = self._new_slide()
        self._rect(slide, 0, 0, SLIDE_WIDTH, SLIDE_HEIGHT, self.theme.deep)
        size, lines = fit(
            title,
            self.theme.heading_font,
            10.5,
            1.6,
            52,
            30,
            bold=True,
            line_spacing=1.0,
        )
        self._text(
            slide,
            MARGIN,
            2.55,
            10.8,
            1.7,
            lines,
            size=size,
            font=self.theme.heading_font,
            color=self.theme.on_deep,
            bold=True,
            line_spacing=1.0,
        )
        self._rect(slide, MARGIN, 4.35, 1.4, 0.05, self.theme.accent)
        if subtitle:
            self._fit_block(
                slide,
                subtitle,
                MARGIN,
                4.55,
                9.8,
                1.0,
                18,
                min_size=13,
                color=self.theme.on_deep_muted,
            )
        if contact:
            self._text(
                slide,
                MARGIN,
                5.75,
                9.8,
                0.3,
                contact,
                size=12,
                color=self.theme.on_deep_muted,
            )
        self._footer(slide, color=self.theme.on_deep_muted)
        self.notes(note)
        return slide

    # -- helpers ----------------------------------------------------------

    def _picture_fill(self, slide, path, x, y, w, h):
        picture = slide.shapes.add_picture(str(path), Inches(x), Inches(y), Inches(w), Inches(h))
        try:
            image_w, image_h = picture.image.size
        except (AttributeError, ValueError):
            return picture
        if not image_w or not image_h:
            return picture
        target = w / h
        source = image_w / image_h
        if source > target:
            crop = (1 - target / source) / 2
            picture.crop_left = picture.crop_right = crop
        else:
            crop = (1 - source / target) / 2
            picture.crop_top = picture.crop_bottom = crop
        return picture

    def _plain_table_style(self, table) -> None:
        tbl = table._tbl
        properties = tbl.tblPr
        properties.set("firstRow", "1")
        properties.set("bandRow", "0")
        identifier = properties.find(qn("a:tableStyleId"))
        if identifier is None:
            identifier = OxmlElement("a:tableStyleId")
            properties.append(identifier)
        identifier.text = "{2D5ABB26-0587-4C30-8999-92F81FD0307C}"

    def _fill_cell(self, cell, value: str, header: bool, band: bool) -> None:
        cell.fill.solid()
        cell.fill.fore_color.rgb = (
            self.theme.primary
            if header
            else (self.theme.surface if band else self.theme.background)
        )
        frame = cell.text_frame
        frame.word_wrap = True
        paragraph = frame.paragraphs[0]
        paragraph.alignment = PP_ALIGN.LEFT
        run = paragraph.add_run()
        run.text = value
        run.font.name = self.theme.body_font
        run.font.size = Pt(12 if header else 11)
        run.font.bold = header
        run.font.color.rgb = self.theme.on_primary if header else self.theme.text

    # -- output -----------------------------------------------------------

    def save(
        self, path: str | Path, preview: bool = True, *, preview_path: str | Path | None = None
    ) -> dict:
        """Save and check the deck; use preview_path to name a revision's PNG."""
        from . import qa

        target = Path(path)
        target.parent.mkdir(parents=True, exist_ok=True)
        self.prs.save(target)
        issues = qa.check(self.prs)
        report = {
            "path": str(target),
            "slides": len(self.prs.slides),
            "warnings": self.warnings,
            "issues": issues,
        }
        if preview:
            sheet = qa.preview(target, preview_path or target.parent / "preview.png")
            report["preview"] = str(sheet) if sheet else None
            if sheet is None:
                report["warnings"].append("preview rendering unavailable")
        print(json.dumps(report, indent=2, ensure_ascii=False))
        return report
