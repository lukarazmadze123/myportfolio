/** Everything about you that could change lives here. */
export const site = {
  name: 'Luka Razmadze',
  title: 'Luka Razmadze: web developer, graphic designer and prompt engineer in Tbilisi',
  description:
    'I bring code, visual identity and practical AI workflows together to build fast, thoughtful digital experiences. Based in Tbilisi, Georgia.',
  /** The real domain, from NEXT_PUBLIC_SITE_URL. Search engines and link previews need it. */
  url: process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
  email: 'razmadzeluka399@gmail.com',
  linkedin: { label: 'LinkedIn', href: 'https://www.linkedin.com/in/luka-razmadze-b5633a326/' },
} as const

/** What is still open here. The build lists it, see scripts/todos.mjs. Delete a line when it is settled. */
export const siteTodos: string[] = []

/** What people write about. The first word of the subject line. */
export const topics = ['A website', 'Visual identity', 'An AI workflow', 'Something else'] as const

export const nav = [
  { label: 'Work', scene: 'work' },
  { label: 'Skills', scene: 'disciplines' },
  { label: 'About', scene: 'about' },
  { label: 'Contact', scene: 'contact' },
] as const
