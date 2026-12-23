/** Everything about you that could change lives here. */
export const site = {
  name: 'Luka Razmadze',
  title: 'Luka Razmadze: web developer, graphic designer and prompt engineer in Tbilisi',
  description:
    'I bring code, visual identity and practical AI workflows together to build fast, thoughtful digital experiences. Based in Tbilisi, Georgia.',
  /** The real domain, from NEXT_PUBLIC_SITE_URL. Search engines and link previews need it. */
  url: process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
  email: 'luka.razmadze@gmail.com',
  linkedin: { label: 'linkedin.com/in/luka-razmadze', href: 'https://www.linkedin.com/in/luka-razmadze' },
  /** Free key from web3forms.com. Without it the form opens the visitor's mail app instead. */
  web3formsKey: process.env.NEXT_PUBLIC_WEB3FORMS_KEY ?? '',
} as const

/** What is still open here. The build lists it, see scripts/todos.mjs. Delete a line when it is settled. */
export const siteTodos = [
  'Contacts: luka.razmadze@gmail.com and linkedin.com/in/luka-razmadze come from the old mockup, confirm both',
]

/** What people write about. The first word of the subject line. */
export const topics = ['A website', 'Visual identity', 'An AI workflow', 'Something else'] as const

export const nav = [
  { label: 'Work', scene: 'work' },
  { label: 'Skills', scene: 'disciplines' },
  { label: 'About', scene: 'about' },
  { label: 'Contact', scene: 'contact' },
] as const
