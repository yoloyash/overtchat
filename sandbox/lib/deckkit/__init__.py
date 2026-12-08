"""Build designed, editable PowerPoint decks from a small slide vocabulary.

The deck owns the layout; the caller supplies content. That keeps output
consistent and makes overflow, type and theme problems visible before delivery.

Quick start::

    from deckkit import Deck

    deck = Deck(theme="editorial", footer="Acme · Q3 2026")
    deck.title_slide("Revenue grew 18%", subtitle="Leadership review")
    deck.metrics("Three numbers tell the quarter", [
        {"value": "18%", "label": "Revenue growth", "detail": "Year over year"},
        {"value": "94%", "label": "Retention", "detail": "Above target"},
        {"value": "42 min", "label": "Support response", "detail": "Down 31%"},
    ])
    deck.save("outputs/review.pptx")

Available themes: ``swiss``, ``editorial``, ``midnight``, ``forest``,
``cobalt`` and ``signal``. Use ``inventory()`` and ``replace_text()`` to
change an existing deck, and ``check()`` for a standalone layout report. Cards
take an ``icon`` from the offline Tabler catalog; search it with
``icon_names("server")``.
"""

from .deck import Deck, clear_slides, delete_slide
from .icons import icon_names, icon_png, icon_svg
from .inspect import inventory, replace_text, slide_text
from .qa import check, preview
from .theme import THEMES, Theme, names

__all__ = [
    "Deck",
    "Theme",
    "THEMES",
    "names",
    "clear_slides",
    "delete_slide",
    "icon_names",
    "icon_png",
    "icon_svg",
    "inventory",
    "replace_text",
    "slide_text",
    "check",
    "preview",
]
