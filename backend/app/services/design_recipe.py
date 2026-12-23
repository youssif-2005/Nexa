"""A recipe per old design: the design written out as a precise prompt plus the list of its elements, saved with
its Ad Template. Later ads use it to rebuild the same design with a new product, or to invent new designs in the
same style.

Two sources, never mixed silently:
- code (always): built from what the code measured (format, background scene, band, frame, palette, text and
  logo positions). Nothing is guessed: what was not measured is left out.
- ai (when a vision model with a paid key is set up, task design_breakdown): the model looks at the design and
  writes the recipe; the code facts are given to it and win where they disagree.

Recipes never name the product or copy the ad's text: they describe the design around the product.
"""

from __future__ import annotations

from app.services import style_measure as measure

FORMAT_WORDS = {"1:1": "square 1:1", "4:5": "vertical 4:5", "9:16": "tall 9:16 story", "16:9": "wide 16:9"}


def _color_names(hexes: list[str]) -> str:
    return ", ".join(h.upper() for h in hexes[:4] if h)


def _where(box: dict | None) -> str | None:
    if not box:
        return None
    cx, cy = box["x"] + box["w"] / 2, box["y"] + box["h"] / 2
    v = "top" if cy < 0.36 else "bottom" if cy > 0.64 else "middle"
    h = "left" if cx < 0.36 else "right" if cx > 0.64 else "center"
    size = box["w"] * box["h"]
    big = "large" if size > 0.3 else "medium" if size > 0.12 else "small"
    return f"{big}, {v} {h}" if h != "center" else f"{big}, {v} center"


def from_code(template: dict, palette: list[str], layout: dict | None = None) -> dict:
    """The design as a prompt, from measured facts only."""
    v = template.get("value") or {}
    sc = template.get("scene") or {}
    elements: list[str] = []
    bits = [f"A {FORMAT_WORDS.get(v.get('format'), 'square')} social media ad design"]
    bg = v.get("background") or {}
    if bg.get("type") == "solid" and bg.get("colors"):
        bits.append(f"flat solid background {bg['colors'][0]}")
    elif bg.get("type") == "gradient" and len(bg.get("colors") or []) >= 2:
        bits.append(f"smooth gradient background from {bg['colors'][0]} to {bg['colors'][1]}")
    if sc.get("known"):
        light = {"warm": "warm", "cool": "cool", "neutral": "neutral"}.get(sc.get("temperature"), "")
        tone = (
            "dark" if sc.get("brightness", 0.5) < 0.33 else "bright" if sc.get("brightness", 0.5) > 0.66 else "mid-tone"
        )
        wall = f" ({sc['wall']})" if sc.get("wall") else ""
        bits.append(f"{tone}, {light} lit back wall{wall}".replace(" ,", ","))
        if sc.get("bokeh", 0) >= 2:
            bits.append("soft out-of-focus lights in the background")
            elements.append("bokeh lights")
        if sc.get("pattern"):
            bits.append("a subtle repeating pattern on the background")
            elements.append("background pattern")
        if sc.get("horizon"):
            surface = {
                "wood": "a wooden table top",
                "stone": "a pale stone counter",
                "plain": "a plain surface",
                "textured": "a textured surface",
            }.get(sc.get("surface"), "a surface")
            bits.append(f"{surface} starting at {round(sc['horizon'] * 100)}% of the height, seen at a slight angle")
            elements.append(sc.get("surface") or "surface")
        if sc.get("soft"):
            bits.append("shallow depth of field")
        if sc.get("lightSide") in ("left", "right", "top"):
            bits.append(f"light coming from the {sc['lightSide']}")
    for b in v.get("bands") or []:
        bits.append(f"a {b.get('shape', 'straight')} color band at the {b.get('position')} in {b.get('color')}")
        elements.append(f"{b.get('shape', 'straight')} band")
    frame = v.get("frame")
    if frame and frame != "none":
        bits.append(
            {
                "border": "a thin border frame",
                "rounded_border": "a rounded border frame",
                "corner_shapes": "decorative shapes in the corners",
                "circle_behind_product": "a colored circle behind the product",
                "brush_stroke": "a brush stroke behind the product",
            }.get(frame, frame)
        )
        elements.append(frame)
    where = _where(v.get("productSlot"))
    if where:
        bits.append(f"the product placed {where}")
    for t in v.get("textSlots") or []:
        w = _where(t)
        if w:
            bits.append(f"{t.get('role', 'text')} area {w.split(', ')[1]} ({t.get('weight', 'bold')})")
            elements.append(f"{t.get('role', 'text')} area")
    lay = layout or {}
    if not v.get("textSlots") and lay.get("text_position") in ("top", "bottom", "center"):
        bits.append(f"room for a {lay.get('text_weight', 'bold')} headline at the {lay['text_position']}")
    if v.get("logoSlot"):
        bits.append(f"logo area {_where(v['logoSlot']).split(', ')[1]}")
        elements.append("logo")
    if palette:
        bits.append(f"brand palette {_color_names(palette)}")
    bits.append("professional commercial look, clean composition")
    return {"prompt": ". ".join(bits)[:900], "elements": sorted(set(elements)), "source": "code"}


def scene_of(template: dict, path) -> dict:
    """The scene facts for a template made before scenes were measured."""
    if template.get("scene"):
        return template["scene"]
    try:
        return measure.scene(path, (template.get("value") or {}).get("productSlot"))
    except Exception:  # noqa: BLE001  (an unreadable old crop only loses the scene facts)
        return {"known": False}
