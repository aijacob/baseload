#!/usr/bin/env python3
"""Generate the baseload logo SVGs.

The mark: a load chart. The amber block is the base load, the part every
session pays before any work. The line above it is the work that comes and
goes. Type is JetBrains Mono ExtraBold, converted to outlines so the SVGs
render the same everywhere, including GitHub.

    pip install fonttools brotli
    python3 assets/src/logo.py
"""

from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
OUT = HERE.parent
FONT = HERE / "fonts" / "jetbrains-mono-latin-800-normal.woff2"

INK = "#0F1115"
PAPER = "#F3EEE3"
AMBER = "#F5A524"

# Mark geometry on a 64 x 64 grid.
CURVE = "M13 30.5C18.5 30.5 19.5 19 25 19S30.5 27.5 35 27.5 42 15 51 15"


def mark(x=0, y=0, size=64, tile=True, line=PAPER, edge=None):
    s = size / 64
    parts = [f'<g transform="translate({x} {y}) scale({s:.4f})">']
    if tile:
        stroke = f' stroke="{edge}" stroke-width="1.5"' if edge else ""
        inset = 0.75 if edge else 0
        parts.append(f'<rect x="{inset}" y="{inset}" width="{64 - 2 * inset}" height="{64 - 2 * inset}" rx="14" fill="{INK}"{stroke}/>')
    parts.append(f'<rect x="11" y="37" width="42" height="14" rx="3.5" fill="{AMBER}"/>')
    parts.append(f'<path d="{CURVE}" fill="none" stroke="{line}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>')
    parts.append("</g>")
    return "".join(parts)


def text_path(text, x, baseline, size, fill):
    font = TTFont(FONT)
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    upm = font["head"].unitsPerEm
    scale = size / upm
    out = []
    pen_x = 0
    tracking = -0.02 * upm
    for ch in text:
        name = cmap[ord(ch)]
        g = glyphs[name]
        pen = SVGPathPen(glyphs)
        g.draw(TransformPen(pen, (scale, 0, 0, -scale, x + pen_x * scale, baseline)))
        out.append(pen.getCommands())
        pen_x += g.width + tracking
    width = (pen_x - tracking) * scale
    return f'<path fill="{fill}" d="{" ".join(out)}"/>', width


def wordmark(text_fill, file, edge=None):
    size = 52
    h = 64
    glyphs, w = text_path("baseload", 80, 47, size, text_fill)
    total = round(80 + w + 2)
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total} {h}" width="{total * 2}" height="{h * 2}" role="img" aria-label="baseload">'
        f"{mark(edge=edge)}{glyphs}</svg>\n"
    )
    (OUT / file).write_text(svg)
    print("wrote", (OUT / file).relative_to(OUT.parent))


def main():
    (OUT / "logo.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="256" height="256" role="img" aria-label="baseload">{mark()}</svg>\n'
    )
    print("wrote assets/logo.svg")
    wordmark(INK, "logo-wordmark-light.svg")  # for light backgrounds
    wordmark(PAPER, "logo-wordmark-dark.svg", edge="#3A3F4A")  # for dark backgrounds


if __name__ == "__main__":
    main()
