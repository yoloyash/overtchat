---
name: presentations
description: Create, edit and reconstruct designed, editable PowerPoint (.pptx) decks with the bundled deckkit.
---

# Presentations

Use this for any request to create, rewrite, extend or restyle a deck. The
`deckkit` module owns the grid, type scale and fitting; you supply the story and
the content. Read this whole file before writing code.

## Non-negotiables

- 16:9. One message per slide. Action titles, not labels: "Revenue grew 18%"
  beats "Revenue".
- At most six bullets and roughly 45 words per content slide. Split the slide
  instead of shrinking text below 12 pt.
- Never write raw `python-pptx` layout code for new slides. Use `deckkit`; raw
  coordinates are how decks end up with overlaps and 4:3 pages. The exception is
  a 1:1 reconstruction from supplied screenshots (see below).
- Always render a PNG preview and fix every warning or layout issue before you
  link the deck. Use `Deck.save(preview=True)` for new decks or `qa.preview`
  for a deck edited directly with `python-pptx`.
- Invent no facts, numbers, quotes or customer names. Use a clearly marked
  placeholder such as `[Kennzahl einsetzen]` when the source is missing.
- Put `Quelle: …` on every slide with data, and keep the user's language and
  address form.

## Workflow

1. **Brief.** Identify audience, goal, slide count, language, brand/template and
   source files. If one of these is genuinely blocking, ask one short question.
   Otherwise choose a sensible default and state it in the reply.
2. **Outline.** Write one line per slide: action title plus archetype. Aim for
   6–12 slides. A deck is an argument, not a list of topics.
3. **Build.** Pick a theme and call the archetypes. Keep the code short.
4. **Look.** Inspect the contact sheet returned by the tool. Fix crowding,
   overflow, weak titles and inconsistent emphasis; render again if needed.
5. **Deliver.** Link the returned `.pptx` and PNG preview by their actual
   filenames, and name any assumptions.

Each `run_python` call starts fresh. Save the deck and render its preview in
the same call. If you need a later call, read the returned files from
`uploads/`, never from an earlier call's `outputs/`.

## Themes

| Theme | Use for |
| --- | --- |
| `editorial` | warm, calm, strategy and narrative decks (default for German business) |
| `swiss` | neutral, precise, board and consulting material |
| `midnight` | product launches, keynotes, dark rooms |
| `forest` | sustainability, long-term, premium |
| `cobalt` | corporate, technical, trustworthy |
| `signal` | minimal, high-contrast, one accent color |

## Archetypes

| Method | Use for |
| --- | --- |
| `title_slide(title, subtitle, kicker)` | cover; title is the thesis |
| `section(number, title, subtitle)` | chapter break |
| `statement(text, kicker, source)` | one strong claim, no bullets |
| `bullets(title, items, takeaway)` | 3–6 points with one takeaway |
| `cards(title, cards, columns)` | 3–4 parallel ideas or options |
| `metrics(title, metrics)` | 3–4 KPIs, one number each |
| `compare(title, left, right)` | before/after, us/them, option A/B |
| `timeline(title, steps)` | 3–5 phases or a roadmap |
| `quote(text, author, role)` | testimonial or anchoring quote |
| `image(path, title, body, side)` | photo-led page; `side="full"` for a hero |
| `table(title, headers, rows)` | at most 6 rows × 4 columns |
| `chart(title, categories, series, kind)` | native column, bar, line, area, pie, doughnut |
| `closing(title, subtitle, contact)` | thank-you / next step |

## Build a deck

```python
from deckkit import Deck

deck = Deck(theme="editorial", footer="Acme · Q3 2026")

deck.title_slide(
    "Revenue grew 18% while retention held at 94%",
    kicker="Quarterly review",
    subtitle="Leadership offsite · October 2026",
)
deck.metrics("Three numbers tell the quarter", [
    {"value": "18%", "label": "Revenue growth", "detail": "Year over year"},
    {"value": "94%", "label": "Customer retention", "detail": "Two points above target"},
    {"value": "42 min", "label": "Support response", "detail": "Down 31% from Q2"},
])
deck.chart(
    "Enterprise drove most of the growth",
    ["Q1", "Q2", "Q3", "Q4"],
    {"Enterprise": [12, 18, 24, 31], "SMB": [8, 9, 11, 12]},
    note="Source: Finance, October 2026",
)
deck.bullets("What we will do next", [
    "Move the enterprise onboarding playbook into the product",
    "Cut infrastructure cost per account by 10%",
    "Keep support response under one hour as volume grows",
], takeaway="Three moves, one owner each, reviewed every two weeks.")
deck.closing("Danke", subtitle="Questions and next steps", contact="team@acme.example")

deck.save("outputs/q3-review.pptx", preview=True)
```

`note=` on any archetype writes speaker notes. `deck.warnings` lists fitting
problems; `save()` also prints a JSON report with warnings, issues and the
preview path.

## Charts and tables

- One or two series per chart. More belongs in a table or on another slide.
- Use `kind="column"` for comparison, `"line"` for trend, `"bar"` for long
  category names, `"pie"`/`"doughnut"` only for parts of a whole.
- No 3-D, no dual axes. Round numbers and put units in the title or note.
- A waterfall, Gantt or funnel is not a native chart in `deckkit`; build it
  with cards/timeline, or explain the limitation.

## Images

- Only use image files that exist in the chat uploads. There is no network.
- `side="right"` (or `"left"`) gives a half-page image with text beside it;
  `side="full"` gives a hero image with a text panel.
- Check the caption and the crop in the preview.

## Edit an existing deck

Read the map first; do not guess shape names:

```python
import json
from pptx import Presentation
from deckkit import inventory, replace_text
from deckkit.qa import preview

prs = Presentation("uploads/brand-deck.pptx")
print(json.dumps(inventory(prs), indent=2, ensure_ascii=False)[:8000])
replace_text(prs.slides[2], "Draft title", "Approved title", expected=1)
target = "outputs/brand-deck-updated.pptx"
prs.save(target)
preview(target, "outputs/brand-deck-updated-preview.png")
```

`replace_text` keeps run formatting and fails safely when the expected match is
missing. For structural changes, rebuild the deck instead of patching it.

Append new pages in the existing brand while keeping every original slide:

```python
deck = Deck(template="uploads/brand-deck.pptx", append=True, footer="Acme")
deck.bullets("The next step", ["...", "..."])
deck.save("outputs/brand-deck-extended.pptx")
```

`append=True` requires a 16:9 deck. Existing animations, SmartArt and layouts
are preserved on untouched slides; new slides are native shapes in the deck's
colors and fonts. For a full redesign, use `Deck(template=...)` without
`append` and rebuild the story.

## Reconstruct from screenshots

When the user supplies images of slides and asks for a 1:1 rebuild, the
screenshot is the layout source and raw `python-pptx` placement is allowed.

1. In one measurement call, read each image with PIL. Sample the dominant
   colors and measure the margins, text and artwork in pixels, then convert
   to inches. Reuse coordinates for repeated elements such as cards.
2. Crop the logo and other raster ornaments from the screenshot and keep them as
   images. Do not redraw a logo as text unless the user asks for it.
3. Rebuild text and shapes natively at the measured positions. Use `deckkit` for
   pages that fit an archetype and raw placement for the rest.
4. Render with `save(preview=True)` and compare the contact sheet with the
   source images. Make a correction pass for visible layout or content errors,
   then deliver. Small differences from font rendering and antialiasing are
   expected; do not make further tool calls just to optimize a pixel score.
5. Keep the source screenshots out of the final deck unless the user explicitly
   wants a non-editable facsimile.

If the brand is not one of the themes, start from the closest one and replace
its tokens:

```python
from dataclasses import replace
from deckkit import Deck, THEMES
from deckkit.theme import apply_to, rgb

brand = replace(
    THEMES["midnight"],
    name="brand",
    background=rgb("0B3A5B"),
    deep=rgb("0B3A5B"),
    surface=rgb("103A5C"),
    accent=rgb("D97706"),
    text=rgb("FFFFFF"),
    primary=rgb("FFFFFF"),
    on_deep=rgb("FFFFFF"),
    muted=rgb("B8C7D9"),
    line=rgb("2A4A63"),
)
deck = Deck(theme="midnight")
deck.theme = brand
apply_to(deck.prs, brand)
```

## Quality gate

Before delivering, confirm:

- For decks built with `Deck.save()`, the report has no `warnings` or `issues`.
- For targeted edits, reopen the saved deck and verify the requested change
  and that the untouched slides are still present.
- You actually looked at the PNG preview; titles are readable, nothing overlaps,
  no slide is a wall of text.
- Every data slide has a source; every placeholder is marked.
- The deck has a clear first slide, a clear last slide, and no orphan section.

If a problem cannot be fixed without inventing content, say so in the reply
instead of shipping a broken slide.

## Limits

- New slides have no animations or transitions. Existing ones survive edits.
- SmartArt is preserved but not created.
- The sandbox has no network, so no stock photos or web fonts at build time.
- A 4:3 source deck cannot be extended with `append=True`; rebuild it with
  `Deck(template=...)`.
