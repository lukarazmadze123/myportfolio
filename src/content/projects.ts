/**
 * Every project on the site. To add one, add one object to `projects`:
 * it gets its own world on the home page and a case study at /work/<slug>.
 */

/** Something only Luka knows. Shown in development, listed by the build, never shown to visitors. */
export interface Todo {
  todo: string
}
export const todo = (what: string): Todo => ({ todo: what })
export const isTodo = (value: unknown): value is Todo => typeof value === 'object' && value !== null && 'todo' in value

export interface Screen {
  /** File in public/projects/<slug>/. Without it the site draws a typographic placeholder. */
  src?: string
  alt: string
  /** What the placeholder says. */
  title: string
}

export interface Project {
  slug: string
  name: string
  /** What it is, in one sentence. */
  summary: string
  /** What Luka did, as it reads in a sentence. */
  role: string
  /** Which scene tells its story. `generic` works for any new project. */
  scene: 'cake' | 'journey' | 'prompt' | 'generic'
  /** The colours of its world. `ink` has to reach 4.5:1 on `paper`. */
  world: { paper: string; ink: string; soft: string; accent: string }
  url?: string | Todo
  screens: Screen[]
  study: {
    problem: (string | Todo)[]
    work: (string | Todo)[]
    result: (string | Todo)[]
  }
}

export const projects: Project[] = [
  {
    slug: 'tortini',
    name: 'Tortini',
    summary: 'A cake shop with many branches in and around Tbilisi.',
    role: 'Web development, UI/UX',
    scene: 'cake',
    world: { paper: '#FAF6F0', ink: '#2B1712', soft: '#7A6156', accent: '#7A1F2B' },
    url: todo('Tortini: the address of the official site'),
    screens: [
      { title: 'Home', alt: 'Tortini home page' },
      { title: 'Cakes', alt: 'Tortini cake catalogue' },
      { title: 'Branches', alt: 'Tortini branches page' },
    ],
    study: {
      problem: [
        'Tortini sells cakes from many counters, in Tbilisi and in the towns around it. The website has to feel like one shop, wherever the visitor lives.',
        todo('Tortini: what the client asked for, in their words'),
      ],
      work: [
        'I designed the interface and built it. Warm cream for the paper, dark cocoa for the type, and hairline dividers where most shops would put boxes, so the cakes are the loudest thing on the page.',
        todo('Tortini: may we say that the branch map and the “nearest branch” button are live?'),
      ],
      result: [
        'One editorial system for the whole shop: every page is built from the same few layers, stacked in a different order.',
        todo('Tortini: a result you can prove, such as orders, visits or a quote'),
      ],
    },
  },
  {
    slug: 'geoway-travel',
    name: 'GeoWay Travel',
    summary: 'A tour and expedition platform.',
    role: 'Front-end architecture, interface design',
    scene: 'journey',
    world: { paper: '#D8DBD5', ink: '#22292C', soft: '#4C565A', accent: '#A0603D' },
    url: todo('GeoWay: the live address, once you confirm which one is yours'),
    screens: [
      { title: 'Home', alt: 'GeoWay Travel home page' },
      { title: 'Tours', alt: 'GeoWay Travel tours page' },
      { title: 'Expedition', alt: 'GeoWay Travel expedition page' },
    ],
    study: {
      problem: [
        'Tours and expeditions are sold with big pictures, then buried in tables of dates and conditions. The platform has to keep the feeling of the road and still answer practical questions.',
        todo('GeoWay: who the platform is for and what was not working before'),
      ],
      work: [
        'I planned the front-end architecture and designed the interface. The structure follows a journey: where it starts, what lies on the way, where it ends.',
        todo('GeoWay: the stack and the parts you built yourself'),
      ],
      result: [
        'Slate, copper and a lot of air: an interface that steps back and leaves the view to the mountains.',
        todo('GeoWay: a result you can prove'),
      ],
    },
  },
  {
    slug: 'prompt-workflow-system',
    name: 'Prompt & Workflow System',
    summary: 'A structured AI prompting and automation toolkit.',
    role: 'Prompt engineering, UI',
    scene: 'prompt',
    world: { paper: '#141A3A', ink: '#ECEBF4', soft: '#A5ABCF', accent: '#8E9AE6' },
    screens: [
      { title: 'Request', alt: 'The request before it is structured' },
      { title: 'Prompt', alt: 'The structured prompt' },
      { title: 'Workflow', alt: 'The workflow graph' },
    ],
    study: {
      problem: [
        'Most requests to an AI model are one hurried line. The model fills the gaps with guesses, and every guess has to be corrected by hand.',
      ],
      work: [
        'I built a toolkit that turns that line into four parts: role, context, constraints and output format. The parts travel through a workflow, step by step, instead of one long conversation.',
        todo('Prompt system: which models and tools it runs on'),
      ],
      result: [
        'A request that is written down in the same four parts every time, and a workflow in which each step can be read, checked and reused.',
        todo('Prompt system: an example from real work that may be shown'),
      ],
    },
  },
]

/** The colours of a world, as CSS variables. */
export const worldVars = ({ world }: Project) =>
  ({ '--paper': world.paper, '--ink': world.ink, '--soft': world.soft, '--accent': world.accent }) as Record<string, string>

export const projectBySlug = (slug: string) => projects.find((p) => p.slug === slug)
