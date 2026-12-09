# App design tokens (Task 02)

The app is 05 Bore, grown up: **the 3D bore is the one memorable thing**, and everything around it is quiet. Both themes share one palette family. The dark theme's ground (`#0E1020`) is the light theme's ink, and the dark theme's ink (`#EEF0FA`) is close to the light theme's ground. What changes between them is how elevation works:
- **Dark:** surfaces get lighter as they rise, and borders are fine lines. There are no shadows.
- **Light:** surfaces are white on a cool grey ground and rise with a soft two-layer shadow.

Written before building; values in `ui/app/src/theme.ts`.

## Colour (semantic tokens)
Contrast is WCAG 2, computed from hex. "On" means text drawn on that surface.

| Token | Dark | Light | Use | Worst text contrast |
|---|---|---|---|---|
| `canvas` | `#0E1020` | `#E9ECF4` | app ground, 3D scene background | – |
| `rail` | `#14172B` | `#F3F4F9` | side rail ground | – |
| `surface` | `#1A1E36` | `#FFFFFF` | cards | – |
| `raised` | `#262B4A` | `#EEF0F6` | controls, inputs, unselected segments | – |
| `raisedHi` | `#2C3260` | `#E1E4F0` | hover / pressed control fill | – |
| `ink` | `#EEF0FA` | `#14172B` | body text, finding outlines | 10.7 / 13.9 |
| `strong` | `#FFFFFF` | `#0E1020` | key numbers | ≥ 14 both |
| `inkMuted` | `#CDD2EE` | `#4A5070` | secondary text, axis ticks | 8.1 / 6.2 |
| `accent` | `#FFF4D6` | `#3A43B0` | focus ring, current force curve, selected cell, probe glow | 11.1 / 6.3 |
| `line` | `#3A4070` | `#DDE0EC` | dividers, card borders (decorative) | – |
| `edge` | `#6B73B0` | `#7A80A8` | control borders (non-text, WCAG 1.4.11 ≥ 3:1) | 3.1 / 3.4 on surface |
| `scrim` | `#0E1020` at 72 % | `#F3F4F9` at 80 % | under the number strip over the scene | – |

**Status colours are identical in both themes** (IEC 60601-1-8). They are always a filled chip with an icon and a word, never text colour:
- `fault`: `#B3261E` with white text (6.5:1), octagon icon;
- `caution`: `#F5C518` with black text (12.9:1), diamond icon;
- `notice`: `#3FD0E0` with black text (11.3:1), circle-i icon.

**Selected = a solid ink block** in both themes: Lumen with dark text in dark mode, ink with white text in light mode. A faint tint isn't enough on a projector (Task 01 QA).

## Colour map per theme
- **Dark:** Crameri **berlin**. Its centre is dark, so normal wall is near-black and inclusions glow.
- **Light:** Crameri **vik**. Its centre is light, so normal wall is pale beige and inclusions are deep blue or deep red.

Both run blue = softer to red = stiffer, so the meaning never flips with the theme. They use the official 256-step LUTs, vendored in `ui/core/src/crameri.ts`.

Settings → Colour map defaults to **Automatic**, which picks per theme; any map can still be chosen by hand.

Unscanned wall must differ from normal wall in lightness and texture, not just hue:
- **Dark:** unscanned is `#262B4A` with a faint grid; normal is near-black.
- **Light:** unscanned is `#C3C8DA` with a faint grid; normal is beige `#EBE5E0`.

Pending points are dots in both themes.

## 3D scene per theme
| | Dark | Light |
|---|---|---|
| Background | `#0E1020` | `#E9ECF4` |
| Lights | ambient 0.35, key 0.5 cool | ambient 0.35, key 0.5 neutral |
| Tube | emissive 0.85, so the map reads close to true sRGB | same |
| End rings, shell | `edge` `#6B73B0` | `#7A80A8` |
| Probe shaft | `#8F96BF` metal | `#5A6190` metal |
| Probe tip, contact ring | `#FFF4D6`, glow plus point light | `#3A43B0`, no glow |
| Bloom | threshold 1.0, 0.55 (tip only) | off |
| Vignette | 0.55 | off |

## Type
Mona Sans Variable (bundled), as in 05:
- **Display numbers:** width 125 %, weight 300, proportional lining figures.
- **UI text:** width 100 %, weight 450–650.

Size floors at 1920:
- Live: 22 px; key numbers 96–112 px.
- Operator screens: 17 px.

## Shape, space, elevation
- **Radius by hierarchy:** rail cards 16, controls 10, chips and the control pill full. The scene has no radius.
- **Spacing scale:** 4 / 8 / 12 / 16 / 24 / 32 / 48. Rail padding 16, card padding 20, gap between cards 12.
- **Elevation in light mode:**
  - cards: `0 1px 2px rgba(20,23,43,.06), 0 4px 14px rgba(20,23,43,.07)`;
  - the floating control pill and dialogs: `0 8px 28px rgba(20,23,43,.16)`.
- **Elevation in dark mode:** a 1 px `line` border and a lighter surface; no shadows, except the control pill, which gets a 1 px `edge` border.

## Motion
- **Easing:** one curve, `cubic-bezier(0.2, 0, 0, 1)`.
- **Durations:** 120 ms for hover and press, 180 ms for selection and toggles, 240 ms for panels, the rail and dialogs.
- **Theme switch:** a 200 ms cross-fade through the browser's View Transitions API.
- **Counters:** numbers count up with NumberFlow.
- **Camera:** the three camera moments from 05 stay.
- **Reduced motion:** turns everything into cuts.

## Layout (1920 × 1080)
```
┌ top bar 72: mark · screens · Simulated data · theme · Stop ───────────────┐
│                                                 │ rail 480 (Results 560) │
│  3D bore (≥ 65 % width)                         │  cards, scrolls        │
│  number strip (Live, top-left, on scrim)        │                        │
│                    [ control pill (Live) ]      │  [« collapse]          │
└ footer 48: Student prototype, not a medical device ───────────────────────┘
```
- **Presenter mode** (`P`, Live): the rail collapses, the number strip grows, and the map becomes a 640 × 480 inset at the bottom right of the scene.
- **Trials and Settings:** a centred content column, up to 1600 px, over a dimmed, blurred scene.
