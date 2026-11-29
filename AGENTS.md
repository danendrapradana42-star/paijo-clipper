# AGENTS.md

Mandatory engineering, design, copy, and verification rules for Paijo Clip (Web & Electron Desktop).

## Reading order before building or editing

1. Read `DESIGN.md` first for Paijo Clip's brand palette, typography, contrast-verified pairings, layout cadence, and Liveliness Dials (`ENERGY 2 / RHYTHM 2 / MOTION 1`). `DESIGN.md` defines the product's intentional dark studio identity.
2. Read and enforce `.agents/skills/antislop/SKILL.md` (`antislop`) and `.agents/rules/antislop.md` on every task.
3. Load matching task skills alongside core `antislop`:
   - UI, CSS, components, modals, icons, contrast, or accessibility: `.agents/skills/antislop-ui/SKILL.md` and `.agents/skills/antislop-human/SKILL.md`
   - Mobile responsiveness, spacing, breakpoints, overflow, or touch targets: `.agents/skills/antislop-layoutmobile/SKILL.md`
   - Copywriting, tooltips, prompts, changelogs, or documentation: `.agents/skills/antislop-copywriting/SKILL.md`
   - Backend APIs, Electron IPC, TypeScript types, error handling, or packaging: `.agents/skills/antislop-code/SKILL.md`

## Core non-negotiables

- Verify foreground/background contrast numerically via `python3 .agents/skills/antislop-human/contrast-check.py <fg> <bg>` (WCAG AA >= 4.5:1 normal text, >= 3.0:1 large text/controls). Use `#070e20` dark ink on `#ff6b00`/`#ff8224` orange buttons (`6.73:1` PASS) and `#8ca3cf` or `#93a7cc` on dark cards rather than sub-AA muted blues.
- Never use em dashes (`—`) in UI copy, page titles, placeholders, changelogs, or AI narration scripts.
- Keep `cursor: pointer` on enabled interactive controls, `cursor: not-allowed` on disabled controls, visible `:focus-visible` outlines, keyboard activation on custom controls, and `Escape` dismissal on modals and drawers.
- Never fabricate statistics, testimonials, fake timings, or mock telemetry; verify builds with `npm run build`, `npx tsc --noEmit`, and `npm run electron:bundle`.
