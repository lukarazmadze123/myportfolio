<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Handoff: 25 December 2026

The list of 24 December is done: Tbilisi rendered anew and alive (windows, water, bridge, people, cars, tower, wheel, funicular) on the portfolio and in the GeoWay footer, Sentinel-2 ground colour on both maps, stills, README and BUILD_LOG.

Type, by the owner's choice: titles in Dachi The Lynx (typeface.ge), the small text shared between Cherry Cream Soda, Spicy Rice, Holtwood One SC and Iceberg (roles in `src/app/globals.css`, sizes in `src/app/fonts.ts`). Dachi has no published licence: it stays out of git, and needs the author's permission before publishing.

The owner's next request is done too: the flight to Gergeti is shorter (3.1 screens instead of 5.1, 2.5 on a phone) with rendered postcards of the places on the way, and in Tbilisi cars follow whole streets in their lane while people keep to pavements and footways.

After that the owner replaced the David scan with a lighter model of their own, a marble bust (Poly Haven, CC0): 451 KB to download against 1383 KB on a desktop. Its raw files in `new model/` stay out of git.

### Rules that stay

- No photographs in the portfolio. Tbilisi and the GeoWay travel map are built in Blender at the highest quality.
- No Georgian traditional objects or ornaments on the bust or in the portfolio design: it is a web developer's portfolio. GeoWay Travel (`C:\Users\razma\Desktop\geoway-travel-site`) counts as much as this folder.
- Commit, push or deploy only when asked.
- The Resend key lives only in each project's `.env.local`. Never print or commit it. Do not send more test mails.

### Where the pictures come from

- Bust: Blender on `scripts/blender/bust.py` (`assets-src/marble_bust_01` into `assets-src/bust`, always with `--disable-autoexec`; the command is at the top of the file), then `npm run model`. The landmarks `FACE`, the places of the things (`collection.ts`) and the framing (`FOOT`, `CROWN` in `engine/head.ts`) are read off this bust.
- City: `node scripts/build-town.mjs data`, Blender on `scripts/blender/town.py` and `walkers.py` (into `assets-src/town`), `node scripts/build-town.mjs pack`; then in GeoWay `node scripts/map/dusk.mjs ../portfolio`. Where people walk and cars drive is worked out in `town.py`; `--dry` writes only that again, without rendering.
- Road map: `node scripts/build-map.mjs data`, Blender on `scripts/blender/map.py -- assets-src/map public/map` (the landmarks are in `marks.py`; `--marks` builds only them), `node scripts/build-map.mjs pack`.
- Fonts: `scripts/fetch-fonts.mjs` gets Dachi; the Google fonts and their licences are in `src/fonts`.
- Road postcards: Blender on `scripts/blender/cards.py -- assets-src/map assets-src/cards`, then `node scripts/build-map.mjs cards`.
- GeoWay relief: `node scripts/map/data.mjs`, Blender on `scripts/map/georgia.py -- assets-src/georgia`, `node scripts/map/pack.mjs`.
- The satellite mosaics are cached as `assets-src/sentinel/*.rgb` in each project; delete one to download it again. A scene that still cannot be read after several tries is left out, at most five.
- The GeoWay case study shows `public/projects/geoway-travel/home.webp`, a screenshot of the GeoWay first screen at 1440 x 900, scaled to 2000 wide.

### Last checks, 25 December

Portfolio: build, typecheck, lint clean; `check-mail` 26, `check-form` 14 and 14, `check-dot` 205/205 and 169/169, `check-nav` 20 and 17, `check-rest` 41/41 and 34/34, `check-size` 6, `check-speed --cpu 3` every scene at 80 fps or more (140 on a phone); single desktop frames of 60 to 80 ms as the words fly in the prompt scene (the same before the bust), at most 33 ms on a phone. GeoWay: `npm run lint` (its type check) and build, footer looked at on desktop.

### Open for the owner

Section 8 of `BUILD_LOG.md`. Also: GeoWay gained dev dependencies `sharp` and `geotiff`, and its hotel names and package contents are unconfirmed.
