# Luka Razmadze, portfolio

A scrollytelling site in Next.js, GSAP and three.js. Two ideas carry it:

- **The bust is the craft.** One marble bust stays with the visitor: a developer's things, then a blueprint, then marble. It stands in front of a painted wall, in the sun that comes through a studio window.
- **The red period is the protagonist.** The dot after "intent." is one element on one path. It becomes the disc behind the bust, the pen, the cherry on a cake, a traveller, a pulse, the evening sun over Tbilisi, the ground under the contact form, and at the end the full stop of "Made in Tbilisi."

Everything on screen is a function of the scroll position, so the story plays backwards as cleanly as forwards.

## Run it

You need Node.js 22.18 or newer. (Next.js itself is content with 20.9, but the list of open points reads TypeScript directly.)

```bash
npm install
npm run dev        # http://localhost:3000
```

The first start downloads the title typeface, Dachi The Lynx, from typeface.ge, so it needs the internet once. No licence is published for it, so it is not in the repository. **Before publishing the site, get the author's permission for it** (Mariam Chachanidze, or info@typeface.ge). The four Google fonts of the small text are in the repository with their licences.

## Build it and put it online

```bash
npm run build
npm start          # serves the finished site at http://localhost:3000
```

The pages are finished files, but the contact form needs a small function on the server (`src/app/api/contact/route.ts`). So the host has to run Next.js: Vercel, or any machine with Node.js. A host that only serves files cannot send the mail.

On Vercel: import the repository, enter the settings below under Settings, Environment Variables, and deploy.

After every build you get a list of what is still open (`npm run todos` shows it again): missing settings, missing screenshots, facts that nobody has confirmed yet.

## Settings

Copy `.env.example` to `.env.local`:

| Name | What it does |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | The address the site lives at. Link previews, the sitemap and canonical addresses are built from it. Public. |
| `RESEND_API_KEY` | Key from [resend.com](https://resend.com) for the contact form. **A secret:** it stays on the server, never gets the prefix `NEXT_PUBLIC_` and never goes into the repository. |
| `CONTACT_TO_EMAIL` | Where the messages arrive. |
| `CONTACT_FROM_EMAIL` | The sender. `onboarding@resend.dev` works for a test and only delivers to the owner of the Resend account. For any other recipient it has to be an address on a domain that is verified in Resend. |

Without the last three the form opens the visitor's mail app with the message filled in.

The function checks every field again, answers programs that fill in the hidden box with a polite nothing, and lets one address send five messages in ten minutes. That count lives in the memory of one server, so it slows somebody down but does not stop a real attack.

Email, LinkedIn, the menu and the topics of the form are in `src/config/site.ts`.

## Add a project

Add one object to `projects` in `src/content/projects.ts`. That is all: the project gets its own world on the home page, a case study at `/work/<slug>`, a place in the sitemap and in the chain of "next project" links.

```ts
{
  slug: 'my-project',
  name: 'My Project',
  summary: 'What it is, in one sentence.',
  role: 'What you did',
  scene: 'generic',
  world: { paper: '#E9E4D8', ink: '#1E2320', soft: '#59605A', accent: '#2F6B4F' },
  url: 'https://example.com',
  screens: [
    { title: 'Home', alt: 'My Project home page', src: 'home.jpg' },
    { title: 'Detail', alt: 'My Project detail page', words: 'What it says until there is a picture' },
  ],
  study: {
    problem: ['Why it was needed.'],
    work: ['What you did about it.', todo('the name of the photographer')],
    result: ['What came of it.'],
  },
},
```

- `ink` and `soft` need a contrast of at least 4.5:1 on `paper`, and so does `paper` on `accent`.
- `words` is what a page of type says as long as there is no screenshot. It fills the page by itself. Without it you see the title.
- `todo('…')` marks what you do not know yet. You see it in development and in the list after the build. Visitors never see it.
- Then take its picture for link previews: `npm run stills -- social` while `npm run dev` is running.

`generic` is a finished scene for any project: the dot pulls the screenshots up one after another and stays in the last one as the pin. It shows up to four.

A project with a story of its own gets its own component. Write it next to `Cake.tsx`, `Journey.tsx` and `Prompt.tsx` in `src/scenes/work`, wrap it in `<World>`, and add its name to `SCENES` in `Work.tsx` and to `scene` in `projects.ts`. `Wall.tsx` is the shortest one to learn from: `frame` draws one moment, `moves` tells the dot where to go, `manner` says how the lines of text arrive (`rise`, `fall` or `print`).

## Screenshots

Put them in `public/projects/<slug>/` and write the file name into `src` of the matching entry in `screens`. Until then the site shows a page of type instead: the text in `words`, set as large as it fits.

Every place shows the top of the picture and cuts the rest:

| Where | Shape | A good size |
| --- | --- | --- |
| Tortini, `Home` | It becomes the cake: cut into layers, wrapped around it, then unrolled. A tall page. | 1440 × 1760 |
| Case studies | 8:5. The third picture is taller, 5:6 | 1600 × 1000, the third 1440 × 1760 |
| `generic` | 8:5 | 1600 × 1000 |

JPEG or WebP, below about 400 KB each. The road to Gergeti is a 3D map and the prompt scene shows the first screen of this very site as its result, so the screenshots of those two projects appear only in their case studies.

## Change the model

The bust is "Marble Bust 01" by Rico Cilliers, from [Poly Haven](https://polyhaven.com/a/marble_bust_01) (CC0). Put its `.blend` and its `textures` folder into `assets-src/marble_bust_01`, then:

```bash
blender --background --disable-autoexec assets-src/marble_bust_01/marble_bust_01_4k.blend --python scripts/blender/bust.py -- assets-src/bust
npm run model
```

The Blender script turns the head to the front, scales it into head units, bakes the shade of its folds and writes the mesh with the edges of its faces, which become the blueprint. `npm run model` packs that into `public/models/bust.glb` (Meshopt, about 200 KB) and the pictures of the stone into `public/textures/bust-*.avif`. On a desktop the browser cuts every face into four, so the outline is round; phones get a smaller relief map.

Another model needs its own turn and scale in `scripts/blender/bust.py`, then:

1. Correct the landmarks `FACE` and `PEN` in `src/engine/roles.ts`. The drafting lines and the pen follow them.
2. Check the places of the things in `src/gl/collection.ts`, and the framing and poses in `src/engine/head.ts`.
3. Take the pictures again: `npm run stills`, with `npm run dev` running.

## Change the words and the pictures

- The headline is in `src/scenes/Opening.tsx`, the last one in `src/scenes/End.tsx`.
- What grows on its head, and where, is in `src/gl/collection.ts`. The things are modelled in Blender by `scripts/blender/things.py` and packed by `scripts/build-things.mjs`.
- The wall and the window come from `scripts/build-wall.mjs`.
- The road to Gergeti is built from map data and satellite pictures by `scripts/build-map.mjs` (with `scripts/sentinel.mjs`) and `scripts/blender/map.py`; its landmarks are modelled in `scripts/blender/marks.py`, and `scripts/blender/cards.py` renders the postcards along the way from the same files. The evening over Tbilisi is built by `scripts/build-town.mjs` and `scripts/blender/town.py`, its people and cars by `scripts/blender/walkers.py`. The Blender scripts were run with Blender 5.2. The top of each file says what to run and in which order. Downloads and renders lie in `assets-src`, which git ignores.
- `src/content/credits.ts` names every outside source, and `/credits` is built from that file. A new one needs its line there: most of the licences ask for it.
- After changing a headline, the bust or a picture, run `npm run stills`: the version without motion and the link previews use pictures of them.

## Check it

These drive the Chrome that is installed on your computer. Run them against the finished build (`npm run build && npm start`).

| Command | What it checks |
| --- | --- |
| `npm run check` | The mail function, the form, the dot, the ways around the site and the page at rest, one after another |
| `node scripts/check-mail.mjs` | The mail function with a fake Resend: 26 questions a visitor or a program might ask. Needs no server, sends nothing |
| `node scripts/check-dot.mjs` | Scrolls down and back up: the dot is always there, there is only one, it never jumps, the header stays readable |
| `node scripts/check-nav.mjs [--mobile]` | Links, header, back button, shared links, reload, keyboard |
| `node scripts/check-rest.mjs [--mobile]` | Stops in many places and counts what is still drawn while nobody scrolls |
| `node scripts/check-form.mjs [--mobile]` | Every state of the form with a fake answer. Nothing is sent |
| `node scripts/check-size.mjs` | Changes the window and turns the phone in the middle of the story: the reader stays at the same moment |
| `node scripts/check-speed.mjs [--mobile] [--cpu 2]` | Counts frames, scene by scene |
| `node scripts/shots.mjs work-tortini:1.2,2.1 --both` | Screenshots of any moment, in screens from the start of a scene |
| `npm run typecheck`, `npm run lint` | The code |

## How it works

```
src/app            pages, metadata, global styles, the mail function
src/config         contacts, menu, form topics
src/content        projects, credits, what the renders say about themselves
src/engine         scroll, the timeline of the scenes, the dot, the bust's poses, navigation
src/gl             the 3D head, the things on it, the light on the wall, the map, the evening
src/scenes         one folder or file per scene, plus the case studies, the credits and the 404 page
scripts            building the model, the renders and the maps, the stills, checks
```

- **Scenes** are tall sections with pinned stages. `engine/director.ts` turns the scroll position into the time of a scene, measured in screens. Neighbouring worlds overlap, so one opens while the other is still there.
- **The dot** is one element. Each scene adds moves to one track (`engine/dot.ts`), and a move starts wherever the last one ended. Nothing can make it teleport.
- **The bust** is one geometry. A handful of numbers in `engine/head.ts` decide how much of it is things, lines and marble, where the sun stands and how low it is. The shaders in `gl/shaders` do the rest.
- **The wall** is a picture in the page. The canvas in front of it only draws what takes light away: the shade, the window, the bust's shadow. So the words painted on the wall are real text and still lie in its shadow.
- **The road** is a map of real ground, drawn live in the browser (`gl/map.ts`): heights, land cover, houses and woods from open data, the colour of the ground from the Sentinel-2 satellites, with the light baked in Blender. Postcards of Mtskheta, Ananuri and Gudauri, rendered in Blender from the same ground, come in as the road passes each place. **Tbilisi** is rendered in Blender and cut along its hills, and the dot goes down between the sky and the town (`gl/dusk.ts`). The town lives: windows go dark and light again, the river moves, light runs along the Bridge of Peace, and people walk and cars drive through the streets (`gl/life.ts`).
- **Text** never fades up. Every world brings its lines from behind an edge in its own manner (`engine/lines.ts`).
- **At rest** nothing is drawn. The loop only touches the scenes when the scroll, the dot, the window or the light has changed. Whatever else changes a scene has to call `stir()` (`engine/loop.ts`). The one exception is Tbilisi: while it is on screen, it is drawn about 30 times a second, unless the visitor asks for less motion.
- **Two compositions.** Screens that are taller than wide get their own layout and shorter scenes, not a smaller desktop.
- **Weak devices** get a plainer model, smaller pictures and fewer pixels, chosen in `gl/quality.ts` and corrected while the site runs. WebGL stops as soon as the bust is out of sight.
- **Without motion** (reduced motion, no WebGL, no JavaScript) every scene is a composed picture on a normal page. Nothing is pinned or tied to the scroll.

Tested in Chrome, on Windows and with emulated phones. It avoids features that Safari and Firefox lack or has a fallback for them, but it has not been run on a real iPhone, in Safari or in Firefox yet. Do that before you announce it.

## Licences and credits

| What | Source | Licence |
| --- | --- | --- |
| The marble bust and its textures (Marble Bust 01) | Rico Cilliers, [Poly Haven](https://polyhaven.com/a/marble_bust_01) | CC0 |
| Dachi The Lynx (titles) | Mariam Chachanidze, [typeface.ge](https://typeface.ge/en/font/Dachi+The+Lynx) | All rights reserved; no published licence, ask before publishing |
| Spicy Rice, Holtwood One SC, Iceberg | [Google Fonts](https://fonts.google.com) | SIL Open Font License 1.1 |
| Cherry Cream Soda | [Google Fonts](https://fonts.google.com/specimen/Cherry+Cream+Soda) | Apache License 2.0 |
| Noto Sans Georgian | [Google Fonts](https://fonts.google.com/noto) | SIL Open Font License 1.1 |
| Heights of Georgia | [Terrain Tiles on AWS Open Data](https://registry.opendata.aws/terrain-tiles/), SRTM courtesy of the U.S. Geological Survey | Open data |
| Land cover | [ESA WorldCover 10 m 2021](https://esa-worldcover.org) | CC BY 4.0 |
| Colour of the ground | Copernicus Sentinel-2 Level-2A, from [AWS Open Data](https://registry.opendata.aws/sentinel-2-l2a-cogs/): contains modified Copernicus Sentinel data 2023–2024 | [Free and open](https://sentinel.esa.int/documents/247904/690755/Sentinel_Data_Legal_Notice) |
| Rivers, streets, houses, the road to Gergeti | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | ODbL |
| The plaster of the wall | [Poly Haven](https://polyhaven.com) | CC0 |
| The things on its head, the window, the cake, the blueprint, the icons | Modelled or drawn for this site | |
| GSAP | [gsap.com](https://gsap.com/community/standard-license/) | GSAP standard licence, free for sites like this one |

No picture is made by an image generator. The map, the city and the things are modelled by the scripts in this repository and rendered in Blender.

The code itself carries no open licence.
"# myportfolio" 
