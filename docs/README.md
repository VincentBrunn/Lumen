# Static site

This folder is served by GitHub Pages at <https://vincentbrunn.github.io/Lumen/>. It is plain HTML, CSS and JavaScript: no build step, no CDN, no account. Fonts and three.js are vendored in `assets/`. To view it offline, serve the folder with any web server:

```bash
python3 -m http.server 8000 --directory docs
```

| Path | Page | Source |
|---|---|---|
| `index.html` | Landing page | Hand-written |
| `app/` | The Lumen app | Built from `software/ui/app` by `software/scripts/build-lumen.sh`. Do not edit by hand |
| `wiring/` | Wiring sheet: schematic, driver board, cables, 3D wiring model | Single self-contained page |
| `concept/` | The interactive concept model the design started from | Single self-contained page |
| `bench/` | Bluetooth bench pages for the machine | Copies of `firmware/ble_full/*.html` |
| `brand/` | Brand sheet | Hand-written |
| `media/` | Videos and images used by the pages | |

`.nojekyll` tells GitHub Pages to serve the files as they are.
