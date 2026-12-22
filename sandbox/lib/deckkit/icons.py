"""The offline Tabler catalog, with tintable PNGs for PowerPoint."""

from functools import lru_cache
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from PIL import Image, ImageColor

_CATALOG = Path(__file__).with_name("tabler") / "icons.zip"


@lru_cache(maxsize=1)
def _names() -> tuple[str, ...]:
    with ZipFile(_CATALOG) as catalog:
        return tuple(sorted(
            name.removesuffix(".svg").removeprefix("outline/")
            for name in catalog.namelist()
            if name.endswith(".svg")
        ))


def icon_names(query: str = "", *, limit: int | None = None) -> tuple[str, ...]:
    """Find icon names by substring. Filled variants start with ``filled/``."""
    terms = query.lower().split()
    matches = tuple(name for name in _names() if all(term in name for term in terms))
    return matches[:limit]


def _read_icon(name: str, extension: str) -> bytes:
    key = name if name.startswith("filled/") else f"outline/{name}"
    with ZipFile(_CATALOG) as catalog:
        try:
            return catalog.read(f"{key}.{extension}")
        except KeyError:
            raise ValueError(f"Unknown Tabler icon {name!r}; use icon_names() to search.") from None


def icon_svg(name: str, color: str = "#000000") -> bytes:
    """Read an outline or ``filled/`` Tabler icon as tinted SVG."""
    rgb = "#{:02x}{:02x}{:02x}".format(*ImageColor.getcolor(color, "RGB"))
    return _read_icon(name, "svg").replace(b"currentColor", rgb.encode("ascii"))


def icon_png(name: str, color: str = "#000000") -> BytesIO:
    """Return a tinted transparent PNG, ready for PowerPoint's add_picture."""
    with Image.open(BytesIO(_read_icon(name, "png"))) as source:
        image = Image.new("RGBA", source.size, ImageColor.getcolor(color, "RGB"))
        image.putalpha(source.getchannel("A"))
    stream = BytesIO()
    image.save(stream, format="PNG")
    stream.seek(0)
    return stream
