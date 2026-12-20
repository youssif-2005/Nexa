"""Builds the static TTFs the image overlay uses from the web app's self-hosted Fontsource files.

Fontsource splits each family into unicode subsets (Arabic, Latin). This script turns each subset into a
static bold TTF (variable fonts are pinned at wght=700) and merges the Arabic and Latin subsets into one
file, so Pillow can draw mixed Arabic/English text with one font. Run it once after `npm install` in web/:

    uv run python scripts/build_fonts.py

Pillow on Windows has no text shaper (libraqm), so the overlay shapes Arabic itself with arabic-reshaper,
which outputs Unicode "presentation forms" (FExx). The web fonts reach those shapes only through OpenType
features, so this script also maps every presentation-form code point to the glyph the font's own
init/medi/fina/isol and lam-alef ligature lookups produce.

The output in app/assets/fonts/ is committed (SIL Open Font License, see OFL-*.txt there).
"""

import sys
import unicodedata
from pathlib import Path

from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[2]
FS = ROOT / "web" / "node_modules"
OUT = ROOT / "backend" / "app" / "assets" / "fonts"

FAMILIES = {
    "ReadexPro-Bold.ttf": (
        FS / "@fontsource-variable/readex-pro",
        ["files/readex-pro-arabic-wght-normal.woff2", "files/readex-pro-latin-wght-normal.woff2"],
    ),
    "IBMPlexSansArabic-Bold.ttf": (
        FS / "@fontsource/ibm-plex-sans-arabic",
        ["files/ibm-plex-sans-arabic-arabic-700-normal.woff", "files/ibm-plex-sans-arabic-latin-700-normal.woff"],
    ),
}


def static_ttf(src: Path, tmp: Path) -> Path:
    font = TTFont(src)
    if "fvar" in font:
        font = instantiateVariableFont(font, {"wght": 700})
    font.flavor = None
    font.save(tmp)
    return tmp


FORM_FEATURE = {"<initial>": "init", "<medial>": "medi", "<final>": "fina", "<isolated>": "isol"}


def _lookups(font: TTFont, feature: str) -> list:
    gsub = font["GSUB"].table
    idx = {i for fr in gsub.FeatureList.FeatureRecord if fr.FeatureTag == feature for i in fr.Feature.LookupListIndex}
    return [gsub.LookupList.Lookup[i] for i in sorted(idx)]


def _subtables(lookup):
    for st in lookup.SubTable:
        yield st.ExtSubTable if lookup.LookupType == 7 else st


def _single(font: TTFont, feature: str, glyph: str) -> str:
    for lk in _lookups(font, feature):
        for st in _subtables(lk):
            mapping = getattr(st, "mapping", None)
            if mapping and glyph in mapping:
                return mapping[glyph]
    return glyph


def _ligature(font: TTFont, first: str, second: str) -> str | None:
    for feature in ("rlig", "liga", "calt"):
        for lk in _lookups(font, feature):
            for st in _subtables(lk):
                for lig in getattr(st, "ligatures", {}).get(first, []):
                    if lig.Component == [second]:
                        return lig.LigGlyph
    return None


def add_presentation_forms(font: TTFont) -> int:
    """Map FB50-FDFF and FE70-FEFF to the glyphs the font's GSUB gives the base letters."""
    cmap = font.getBestCmap()
    added: dict[int, str] = {}
    for cp in list(range(0xFB50, 0xFE00)) + list(range(0xFE70, 0xFF00)):
        if cp in cmap:
            continue
        parts = unicodedata.decomposition(chr(cp)).split()
        if not parts or parts[0] not in FORM_FEATURE:
            continue
        feature, bases = FORM_FEATURE[parts[0]], [int(x, 16) for x in parts[1:]]
        if not all(b in cmap for b in bases):
            continue
        if len(bases) == 1:
            glyph = _single(font, feature, cmap[bases[0]])
            if feature == "isol" or glyph != cmap[bases[0]]:
                added[cp] = glyph
        elif len(bases) == 2 and bases[0] == 0x0644:  # lam-alef ligatures
            lam = _single(font, "medi" if feature == "fina" else "init", cmap[0x0644])
            alef = _single(font, "fina", cmap[bases[1]])
            glyph = _ligature(font, lam, alef)
            if glyph:
                added[cp] = glyph
    for table in font["cmap"].tables:
        if table.isUnicode():
            table.cmap.update(added)
    return len(added)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (pkg, parts) in FAMILIES.items():
        tmps = [static_ttf(pkg / p, OUT / f"_tmp{i}.ttf") for i, p in enumerate(parts)]
        merged = Merger().merge([str(t) for t in tmps])
        forms = add_presentation_forms(merged)
        merged.save(OUT / name)
        for t in tmps:
            t.unlink()
        lic = pkg / "LICENSE"
        if lic.exists():
            (OUT / f"OFL-{name.split('-')[0]}.txt").write_text(lic.read_text(encoding="utf-8"), encoding="utf-8")
        print("built", name, (OUT / name).stat().st_size // 1024, "KB,", forms, "presentation forms mapped")


if __name__ == "__main__":
    sys.exit(main())
