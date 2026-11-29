# DESIGN.md — Paijo Clip Visual & Interaction System

## Product Identity

**Paijo Clip** is a local-first 9:16 vertical short-form video editor, batch studio, and AI video creation suite running both in the browser and as a native Windows Electron Desktop app (`v1.6.5`).

The aesthetic is **broadcast engineering console meets creator timeline**: dense, dark grading surfaces that keep 9:16 video frames color-accurate, crisp hairline borders (`1px solid #1e3159`), tabular numerals for timecodes and resource telemetry, and high-visibility signal accents.

---

## Liveliness Dials (R-37)

`Dial: ENERGY 2 / RHYTHM 2 / MOTION 1`

- **ENERGY 2 (Steady Studio):** Structured multi-panel workspace with calm, high-legibility dark surfaces (`#070e20` base, `#0c1733` recessed wells, `#101d3d` cards) paired with purposeful orange (`#ff6b00`) primary CTAs and lime (`#c7ff55`) telemetry highlights.
- **RHYTHM 2 (Balanced Hierarchy):** Sidebar rail (`248px` on `>=lg`, drawer on mobile) + max-width `1240px` workspace canvas. Varied 2-column studio split (player preview vs parameter inspector), compact inline strips for batch queue & hardware telemetry, and unboxed key/value strips where cards are unnecessary.
- **MOTION 1 (Restrained Functional Motion):** Fast state transitions (`150ms`), zero decorative infinite pulse dots or bouncing icons, live SVG/Canvas motion reserved strictly for video playback, timeline scrubbing, audio waveform meters, and live CPU/GPU/RAM sparklines. All transitions honor `@media (prefers-reduced-motion: reduce)`.

---

## Color System (Contrast-Verified via `contrast-check.py`)

All pairings are checked against WCAG 2.1 AA (`>= 4.5:1` normal text, `>= 3.0:1` large text & UI borders):

| Token / Role | Hex | Usage & Verified Contrast |
| --- | --- | --- |
| Surface Base | `#070e20` | App canvas & recessed inputs |
| Surface Sidebar | `#0a1329` | Persistent desktop rail & mobile topbar |
| Surface Well | `#0c1733` | Nested controls, empty states, selects |
| Surface Card | `#101d3d` | Primary workspace panels |
| Surface Elevated | `#16264d` | Secondary buttons & hover elevation |
| Border Subtle / Strong | `#1e3159` / `#2a4173` | Structural 1px framing |
| Text Primary | `#f1f5fc` | Headings & primary body (`17.58:1` on `#070e20`) |
| Text Secondary | `#dce6f7` | Labels & active controls (`14.68:1` on `#0a1329`) |
| Text Supportive | `#b8c7e3` | Body copy on cards (`10.39:1` on `#0c1733`) |
| Text Muted (Minimum AA) | `#8ca3cf` / `#93a7cc` | Captions, placeholders, metadata (`5.82:1`–`6.52:1` on `#16264d`/`#101d3d`) |
| Primary Brand Accent | `#ff6b00` | Primary action fill; **pair with `#070e20` ink (`6.73:1` PASS)**, never white ink (`2.86:1` FAIL) |
| Primary Hover / Text Accent | `#ff8224` | Focus ring (`2px solid #ff8224`), `#070e20` ink hover (`7.75:1` PASS), orange link/tag text on `#0c1733` (`7.14:1` PASS) |
| Telemetry Lime Accent | `#c7ff55` | Timecodes, active badges (`#070e20` ink = `16.35:1`), telemetry charts (`15.06:1` on `#0c1733`) |

---

## Typography

- **UI Sans:** `Plus Jakarta Sans` (weights `400–800`), crisp diacritics and multi-language legibility across Indonesian, English, Spanish, Portuguese, French, Japanese, Korean, and Chinese.
- **Monospace / Telemetry:** `JetBrains Mono` (`500`, `700`) paired with `font-variant-numeric: tabular-nums` on every timer, clip duration range, RAM/VRAM counter, FPS readout, and version tag.
- **Display Caption Fonts (Video Canvas Only):** `Montserrat`, `Anton`, `Bebas Neue`, `Bangers`, `Oswald` loaded dynamically via `fontCatalog.ts` for rendered 9:16 burn-in subtitles.

---

## Iconography & Anti-Slop Rules

- Prefer domain-authentic production icons (`Clapperboard`, `Film`, `Scissors`, `Sliders`, `AudioWaveform`, `Mic`, `Captions`, `Cpu`, `MemoryStick`) over generic AI sparkles.
- Interactive elements always expose explicit pointer affordances (`cursor: pointer` when enabled, `cursor: not-allowed` when disabled) and unmistakable `:focus-visible` keyboard outlines (`#ff8224`).
- Modals (`LocalAiTierModal`) and mobile navigation drawers support `Escape` key dismissal, `role="dialog"`, and accessible labels.
- No em dashes (`—`) anywhere in visible UI copy, navigation breadcrumbs, titles, placeholders, or AI-generated narration scripts.
