"""Color and type presets for generated decks.

A theme is applied twice: the kit uses its tokens while drawing, and the
presentation's theme part is updated so native PowerPoint objects (charts,
tables, later edits) keep the same colors and fonts.
"""

from __future__ import annotations

from dataclasses import dataclass

from lxml import etree
from pptx.dml.color import RGBColor
from pptx.opc.constants import RELATIONSHIP_TYPE as RT

A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
NS = {"a": A[1:-1]}


def rgb(value: str) -> RGBColor:
    """Return an RGBColor from a six-digit hex string."""
    return RGBColor.from_string(value.upper())


def mix(first: RGBColor, second: RGBColor, amount: float) -> RGBColor:
    """Blend ``first`` towards ``second`` by ``amount`` (0 to 1)."""
    amount = max(0.0, min(1.0, amount))
    return RGBColor(
        round(first[0] + (second[0] - first[0]) * amount),
        round(first[1] + (second[1] - first[1]) * amount),
        round(first[2] + (second[2] - first[2]) * amount),
    )


def luminance(color: RGBColor) -> float:
    """Relative luminance, used to pick readable foregrounds."""
    channels = []
    for value in color:
        channel = value / 255
        channels.append(
            channel / 12.92
            if channel <= 0.04045
            else ((channel + 0.055) / 1.055) ** 2.4
        )
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]


def readable_on(color: RGBColor) -> RGBColor:
    """Return near-black or near-white, whichever contrasts with ``color``."""
    return rgb("111111") if luminance(color) > 0.45 else rgb("FFFFFF")


@dataclass(frozen=True)
class Theme:
    """One visual system: surfaces, text colors, accents and type pairing."""

    name: str
    background: RGBColor
    surface: RGBColor
    text: RGBColor
    muted: RGBColor
    primary: RGBColor
    accent: RGBColor
    line: RGBColor
    heading_font: str
    body_font: str
    deep: RGBColor
    on_deep: RGBColor
    series: tuple[RGBColor, ...]

    @property
    def on_primary(self) -> RGBColor:
        return readable_on(self.primary)

    @property
    def on_accent(self) -> RGBColor:
        return readable_on(self.accent)

    @property
    def on_deep_muted(self) -> RGBColor:
        return mix(self.on_deep, self.deep, 0.32)


THEMES: dict[str, Theme] = {
    "swiss": Theme(
        name="swiss",
        background=rgb("FFFFFF"),
        surface=rgb("F4F4F5"),
        text=rgb("18181B"),
        muted=rgb("71717A"),
        primary=rgb("18181B"),
        accent=rgb("DC2626"),
        line=rgb("E4E4E7"),
        heading_font="Calibri",
        body_font="Calibri",
        deep=rgb("18181B"),
        on_deep=rgb("FAFAFA"),
        series=(rgb("18181B"), rgb("DC2626"), rgb("71717A"), rgb("0EA5E9"), rgb("F59E0B")),
    ),
    "editorial": Theme(
        name="editorial",
        background=rgb("FAF7F2"),
        surface=rgb("F1ECE3"),
        text=rgb("1C1917"),
        muted=rgb("78716C"),
        primary=rgb("1C1917"),
        accent=rgb("C2410C"),
        line=rgb("D6D3CE"),
        heading_font="Cambria",
        body_font="Calibri",
        deep=rgb("1C1917"),
        on_deep=rgb("FAF7F2"),
        series=(rgb("1C1917"), rgb("C2410C"), rgb("0F766E"), rgb("1D4ED8"), rgb("A16207")),
    ),
    "midnight": Theme(
        name="midnight",
        background=rgb("0B1220"),
        surface=rgb("111C31"),
        text=rgb("F8FAFC"),
        muted=rgb("94A3B8"),
        primary=rgb("F8FAFC"),
        accent=rgb("22D3EE"),
        line=rgb("1E293B"),
        heading_font="Calibri",
        body_font="Calibri",
        deep=rgb("070D18"),
        on_deep=rgb("F8FAFC"),
        series=(rgb("22D3EE"), rgb("A78BFA"), rgb("F472B6"), rgb("FBBF24"), rgb("34D399")),
    ),
    "forest": Theme(
        name="forest",
        background=rgb("0F2E24"),
        surface=rgb("163A2E"),
        text=rgb("F5F1E8"),
        muted=rgb("A8BDB2"),
        primary=rgb("F5F1E8"),
        accent=rgb("D4A24C"),
        line=rgb("2A4A3D"),
        heading_font="Cambria",
        body_font="Calibri",
        deep=rgb("0A211A"),
        on_deep=rgb("F5F1E8"),
        series=(rgb("D4A24C"), rgb("7FB69E"), rgb("E8D8B0"), rgb("5B8DEF"), rgb("E07A5F")),
    ),
    "cobalt": Theme(
        name="cobalt",
        background=rgb("FFFFFF"),
        surface=rgb("EFF4FF"),
        text=rgb("0B1B3A"),
        muted=rgb("64748B"),
        primary=rgb("1D4ED8"),
        accent=rgb("0EA5E9"),
        line=rgb("DBE4F3"),
        heading_font="Calibri",
        body_font="Calibri",
        deep=rgb("0B1B3A"),
        on_deep=rgb("FFFFFF"),
        series=(rgb("1D4ED8"), rgb("0EA5E9"), rgb("64748B"), rgb("F59E0B"), rgb("10B981")),
    ),
    "signal": Theme(
        name="signal",
        background=rgb("F5F5F3"),
        surface=rgb("EAEAE6"),
        text=rgb("111111"),
        muted=rgb("6B6B6B"),
        primary=rgb("111111"),
        accent=rgb("2563EB"),
        line=rgb("D4D4CE"),
        heading_font="Calibri",
        body_font="Calibri",
        deep=rgb("111111"),
        on_deep=rgb("F5F5F3"),
        series=(rgb("111111"), rgb("2563EB"), rgb("6B6B6B"), rgb("059669"), rgb("D97706")),
    ),
}


def get(name: str | None) -> Theme:
    """Return a theme by name, falling back to ``swiss``."""
    return THEMES.get((name or "swiss").lower(), THEMES["swiss"])


def names() -> list[str]:
    """Return the available theme names."""
    return list(THEMES)


def _theme_part(prs):
    try:
        return prs.slide_masters[0].part.part_related_by(RT.THEME)
    except (KeyError, IndexError):
        return None


def _color(root, tag: str) -> RGBColor | None:
    element = root.find(f".//a:clrScheme/a:{tag}", NS)
    if element is None:
        return None
    value = element.find("a:srgbClr", NS)
    if value is not None:
        return rgb(value.get("val", "000000"))
    value = element.find("a:sysClr", NS)
    if value is not None:
        return rgb(value.get("lastClr", "000000"))
    return None


def _font(root, tag: str) -> str | None:
    element = root.find(f".//a:fontScheme/a:{tag}/a:latin", NS)
    return element.get("typeface") if element is not None else None


def from_presentation(prs) -> Theme:
    """Read colors and fonts from a template, falling back to ``swiss``."""
    part = _theme_part(prs)
    if part is None:
        return get("swiss")
    root = etree.fromstring(part.blob)
    background = _color(root, "lt1")
    text = _color(root, "dk1")
    surface = _color(root, "lt2")
    muted = _color(root, "dk2")
    primary = _color(root, "accent1")
    accent = _color(root, "accent2")
    heading = _font(root, "majorFont")
    body = _font(root, "minorFont")
    if not all((background, text, surface, muted, primary, accent, heading, body)):
        return get("swiss")
    series = tuple(
        color or primary
        for color in (_color(root, f"accent{index}") for index in range(1, 7))
    )
    return Theme(
        name="template",
        background=background,
        surface=surface,
        text=text,
        muted=muted,
        primary=primary,
        accent=accent,
        line=mix(surface, text, 0.16),
        heading_font=heading,
        body_font=body,
        deep=text,
        on_deep=background,
        series=series,
    )


def apply_to(prs, theme: Theme) -> None:
    """Write the theme's colors and fonts into the presentation theme part."""
    part = _theme_part(prs)
    if part is None:
        return
    root = etree.fromstring(part.blob)
    scheme = root.find(".//a:clrScheme", NS)
    if scheme is not None:
        values = {
            "dk1": theme.text,
            "lt1": theme.background,
            "dk2": theme.muted,
            "lt2": theme.surface,
        }
        for index, color in enumerate(theme.series, start=1):
            values[f"accent{index}"] = color
        for tag, color in values.items():
            element = scheme.find(f"a:{tag}", NS)
            if element is None:
                continue
            for child in list(element):
                element.remove(child)
            etree.SubElement(element, A + "srgbClr", val=str(color))
    font_scheme = root.find(".//a:fontScheme", NS)
    if font_scheme is not None:
        for tag, family in (("majorFont", theme.heading_font), ("minorFont", theme.body_font)):
            latin = font_scheme.find(f"a:{tag}/a:latin", NS)
            if latin is not None:
                latin.set("typeface", family)
    part.blob = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
