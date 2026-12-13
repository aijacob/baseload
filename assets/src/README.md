# Image sources

The images in `assets/` are generated from these files. Nothing here ships in the npm package.

| Output | Source |
| :- | :- |
| `logo.svg`, `logo-wordmark-light.svg`, `logo-wordmark-dark.svg` | `logo.py` (type converted to outlines, so the SVGs render the same everywhere) |
| `pr-comment.png` | A real `baseload diff` on a copy of `test/fixtures/full`, laid out by `pr.html.tpl` |
| `hero.png` (2x) and `social-preview.png` (1280 x 640) | `hero.html` |
| `report.png` | The live output of `baseload` on `test/fixtures/full`, rendered by `build.mjs` |
| `../.claude-plugin/icon.png` | `../logo.svg`, rendered at 512 px |

## Regenerate

```bash
node assets/src/build.mjs
```

Needs Chrome, `rsvg-convert` and Python with `fonttools` and `brotli` (`pip install fonttools brotli`). Set `CHROME` to point at another Chrome binary.

## The mark

In a power grid, the base load is the demand that never goes away. The amber block is that floor in an agent's context window, the line above it is the work that comes and goes.

## Fonts

JetBrains Mono (SIL Open Font License, see `fonts/OFL.txt`) from `@fontsource/jetbrains-mono`, and Inter, which the pages take from the system.

Colors: ink `#0F1115`, paper `#F3EEE3`, amber `#F5A524`, red `#E5484D`.
