<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Handoff: paused 24 December 2026

### What the owner asked for

- Latest: **more realistic graphics for Tbilisi and GeoWay, and animation on the Tbilisi view: lights in the buildings and people walking.**
- Standing: no photographs, build Tbilisi and the GeoWay travel map in Blender at the highest quality. No Georgian traditional objects or ornaments on David or in the portfolio design: it is a web developer's portfolio. Both sites count, the portfolio (this folder) and GeoWay Travel (`C:\Users\razma\Desktop\geoway-travel-site`).
- Nothing is committed, pushed or deployed in either project. Do that only when asked.
- The Resend key lives only in each project's `.env.local`. Never print or commit it. Do not send more test mails.

### State

Both redesigns work. Last checks on the portfolio, all on the build that includes the last fix (`aside()` in `src/scenes/work/road.ts`, which stops the dot leaving the screen on the dive to Tbilisi): build and typecheck pass, `check-dot` 225/225 and 183/183, `check-rest` 45/45 and 37/37, `check-size` 6/6. Run before that fix: lint clean, `check-mail` pass, `check-nav` 20 and 17 pass. `check-form`: the lines seen were all ok, the full result was not read. `check-speed` not run.

GeoWay: typecheck, build and a fake-mail test passed, screenshots checked on desktop, phone and tablet.

### Next steps, in order

1. **City render.** `scripts/blender/town_draft.py` is a rewrite of `town.py` that has **never been run**: real windows, balconies, tiled roofs, leaf trees, street lights, promenade, parked cars, light-id and path exports. Test with `blender --background --factory-startup --python scripts/blender/town_draft.py -- assets-src/town --test wide` (Blender 5.2), tune light power and exposure, then replace `town.py` with it. The wide camera was chosen from test renders; the tall one is a guess.
2. **Data and packing** (`scripts/build-town.mjs`): write `kind` and `oneway` for streets and add `path` and `steps` widths; pack the ids map (lossless, full size, grown by 1 px), add a bloom to the town picture, write `src/content/town-life.json` from `marks-<form>.json`.
3. **Sprites:** new `scripts/blender/walkers.py` for walking people (8 frames; side, front, back; several outfits) and cars (side, front, rear), packed into `public/views/life.webp`.
4. **Browser** (`src/gl/dusk.ts`): windows switching from the ids, water shimmer, light wave on the bridge, twinkle far away, haze; sprites for people and cars, blinking tower lamps, wheel, funicular; hide what is behind buildings with the nearness map. Its scale changed (white up to 50 m, black from 8 km), so the haze thresholds in the town shader must change. Animate from a `'gl'` tick at about 30 fps, only while About is on screen, never with reduced motion. Let `scripts/check-rest.mjs` allow About to keep drawing. Check the sun's path in `src/scenes/about/evening.ts` against the new picture.
5. **GeoWay footer:** the same living city (`src/components/Footer.tsx`, `scripts/map/dusk.mjs`).
6. **Realer maps:** Copernicus Sentinel-2 L2A imagery as terrain colour (free; credit "Contains modified Copernicus Sentinel data <year>"), for the portfolio road map (`scripts/build-map.mjs`, `scripts/blender/map.py`) and the GeoWay relief (`scripts/map/data.mjs`, `georgia.py`); better houses, trees and church near the road. Not started.
7. **Finish:** `npm run stills`, `npm run check`, `check-size`, `check-speed`; delete the unused `public/stills/disciplines.webp`; update `README.md` for the animation and `BUILD_LOG.md` (Georgian, **not yet updated for the redesign**).

Facts for `BUILD_LOG.md`, scene lengths in screens, desktop (phone): opening 1.6 (1.25), disciplines 4.72 (3.6), Tortini 3.96 (3.1), GeoWay 5.1 (4.0), Prompt 3.7 (2.9), About 3.4 (2.8), footer 1.3; the whole page is about 23 screens (19). Colours: pine `#13201b`, chalk `#eef0e8`, brick `#b8412a`, stone `#93a098`, paint `#47705f`. Fonts: Cabinet Grotesk, Switzer, Noto Sans Georgian.

### Still to tell the owner in the final report

- Make a new Resend key before launch and revoke the one that was pasted in chat.
- `onboarding@resend.dev` only delivers to the owner of the Resend account; other recipients need a verified domain. One test mail per site was sent; arrival is not confirmed (check spam).
- The old `out/` folder (static export output) was deleted by mistake and is not in the Recycle Bin.
- Removed: the tracked `src/fonts/NotoSerifGeorgian.woff2` and the old export script; on GeoWay the claims that could not be checked (ratings, years, partner and licence statements, fleet and concierge extras). Hotel names and package contents there need confirming.
- The portfolio needs a host that runs Next.js (form function). Vercel settings: `RESEND_API_KEY`, `CONTACT_TO_EMAIL`, `CONTACT_FROM_EMAIL`, `NEXT_PUBLIC_SITE_URL`.
- GeoWay gained dev dependencies `sharp` and `geotiff`.
