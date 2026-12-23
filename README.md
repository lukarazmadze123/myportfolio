# Luka Razmadze, portfolio

A scrollytelling site in Next.js, GSAP and three.js. Two ideas carry it:

- **David is the craft.** One 3D head stays with the visitor: words, then a blueprint, then marble.
- **The orange period is the protagonist.** The dot after "intent." is one element on one path. It becomes the disc behind David, the pen, the cherry on a cake, a traveller, a pulse, the sun, and at the end the whole page.

Everything on screen is a function of the scroll position, so the story plays backwards as cleanly as forwards.

## Run it

You need Node.js 22.18 or newer. (Next.js itself is content with 20.9, but the list of open points reads TypeScript directly.)

```bash
npm install
npm run dev        # http://localhost:3000
```

The first start downloads the two typefaces from Fontshare, so it needs the internet once. Their licence allows hosting them on your own site but not passing them on, which is why they are not in the repository.

## Build it and put it online

```bash
npm run build      # writes the finished site to out/
npm start          # serves out/ at http://localhost:3000
```

`out/` is a plain static site: upload it to any host that serves files. Nothing runs on a server. The host should answer unknown addresses with `404.html`, and it may cache everything under `_next/static` forever.

After every build you get a list of what is still open (`npm run todos` shows it again): missing settings, missing screenshots, facts that nobody has confirmed yet.

## Settings

Copy `.env.example` to `.env.local`:

| Name | What it does |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | The address the site lives at. Link previews, the sitemap and canonical addresses are built from it. |
| `NEXT_PUBLIC_WEB3FORMS_KEY` | Free key from [web3forms.com](https://web3forms.com) for the contact form. Without it the form opens the visitor's mail app with the message filled in. |

Both end up in the public site. Neither is a secret.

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
| GeoWay, all three | Cards along the road, 8:5 | 1600 × 1000 |
| Case studies | 8:5. The third picture is taller, 5:6 | 1600 × 1000, the third 1440 × 1760 |
| `generic` | 8:5 | 1600 × 1000 |

JPEG or WebP, below about 400 KB each. The prompt scene on the home page shows the first screen of this very site as its result, so the screenshots of that project appear only in its case study.

## Change the model

```bash
npm run model -- path/to/scan.stl [--up z|y] [--face 317.5]
```

Takes `.stl`, `.obj` or `.glb` and writes `david.glb` (desktop) and `david-lite.glb` (phones and weak graphics cards) to `public/models`. It simplifies the mesh, chooses the points for the words and the blueprint from the same vertices, bakes the shadows in the folds and compresses everything with Meshopt. `--up` is the axis that points up in the scan, `--face` turns the face to the front, in degrees.

Then:

1. Correct the landmarks `FACE` and `PEN` in `src/engine/roles.ts`. The drafting lines and the pen follow them.
2. Check the poses in `src/engine/head.ts`.
3. Take the pictures again: `npm run stills`, with `npm run dev` running.

## Change the words

- The headline is in `src/scenes/Opening.tsx`. `WOVEN` says how deep each letter hangs in his hair.
- The text David is made of is in `src/content/brief.ts`.
- After changing either, run `npm run stills`: the version without motion uses photographs of them.

## Check it

These drive the Chrome that is installed on your computer. Run them against the finished build (`npm run build && npm start`).

| Command | What it checks |
| --- | --- |
| `npm run check` | The dot, the ways around the site and the page at rest, the next three together |
| `node scripts/check-dot.mjs` | Scrolls down and back up: the dot is always there, there is only one, it never jumps, the header stays readable |
| `node scripts/check-nav.mjs [--mobile]` | Links, header, back button, shared links, reload, keyboard |
| `node scripts/check-rest.mjs [--mobile]` | Stops in many places and counts what is still drawn while nobody scrolls |
| `node scripts/check-form.mjs [--mobile]` | Every state of the form with a fake Web3Forms. Nothing is sent. Needs any text as the key in `.env.local` |
| `node scripts/check-speed.mjs [--mobile] [--cpu 2]` | Counts frames, scene by scene |
| `node scripts/shots.mjs tortini:1.2,2.1 --both` | Screenshots of any moment, in screens from the start of a scene |
| `npm run typecheck`, `npm run lint` | The code |

## How it works

```
src/app            pages, metadata, global styles
src/config         contacts, menu, form topics
src/content        projects, the text David is made of, map data
src/engine         scroll, the timeline of the scenes, the dot, David's poses, navigation
src/gl             the 3D head: loading, shaders, the letters in his hair
src/scenes         one folder or file per scene, plus the case studies and the 404 page
scripts            building the model and the maps, photographs, checks
```

- **Scenes** are tall sections with pinned stages. `engine/director.ts` turns the scroll position into the time of a scene, measured in screens. Neighbouring worlds overlap, so one opens while the other is still there.
- **The dot** is one element. Each scene adds moves to one track (`engine/dot.ts`), and a move starts wherever the last one ended. Nothing can make it teleport.
- **David** is one geometry. A handful of numbers in `engine/head.ts` decide how much of him is words, lines and marble, and the shaders in `gl/shaders` do the rest.
- **Text** never fades up. Every world brings its lines from behind an edge in its own manner (`engine/lines.ts`).
- **At rest** nothing is drawn. The loop only touches the scenes when the scroll, the dot, the window or the light has changed. Whatever else changes a scene has to call `stir()` (`engine/loop.ts`).
- **Two compositions.** Screens that are taller than wide get their own layout and shorter scenes, not a smaller desktop.
- **Weak devices** get a lighter model, fewer letters and fewer pixels, chosen in `gl/quality.ts` and corrected while the site runs. WebGL stops as soon as David is out of sight.
- **Without motion** (reduced motion, no WebGL, no JavaScript) every scene is a composed picture on a normal page. Nothing is pinned or tied to the scroll.

Tested in Chrome, on Windows and with emulated phones. It avoids features that Safari and Firefox lack or has a fallback for them, but it has not been run on a real iPhone, in Safari or in Firefox yet. Do that before you announce it.

## Licences and credits

| What | Source | Licence |
| --- | --- | --- |
| Head of David (KAS2232) | [SMK, Statens Museum for Kunst, on Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Michelangelo_Buonarroti,_Hoved_fra_statuen_af_David,_,_KAS2232,_Statens_Museum_for_Kunst,_3D_model.stl): a 3D scan of a plaster cast after Michelangelo | Public domain |
| Boska, Switzer | [Fontshare](https://www.fontshare.com), Indian Type Foundry | ITF Free Font License: hosting on your own site is allowed, redistribution is not |
| Noto Serif Georgian, Noto Sans Georgian | [Google Fonts](https://fonts.google.com/noto) | SIL Open Font License 1.1 |
| Heights of the Caucasus | [Terrain Tiles on AWS Open Data](https://registry.opendata.aws/terrain-tiles/), SRTM courtesy of the U.S. Geological Survey | Open data |
| River, streets, the road to Gergeti | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | ODbL |
| Tbilisi, the cake, the mountains, the icons | Drawn in code for this site | |
| GSAP | [gsap.com](https://gsap.com/community/standard-license/) | GSAP standard licence, free for sites like this one |

The site does not use stock photographs or generated images. The code itself carries no open licence.
