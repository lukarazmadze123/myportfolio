/** Everything about you that could change lives here. */
export const site = {
  name: 'Luka Razmadze',
  title: 'Luka Razmadze: web developer, graphic designer and prompt engineer in Tbilisi',
  description:
    'I bring code, visual identity and practical AI workflows together to build fast, thoughtful digital experiences. Based in Tbilisi, Georgia.',
  /** TODO(Luka): set NEXT_PUBLIC_SITE_URL to the real domain before going live. */
  url: process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000',
  /** TODO(Luka): both addresses come from the old mockup. Confirm them. */
  email: 'luka.razmadze@gmail.com',
  linkedin: { label: 'linkedin.com/in/luka-razmadze', href: 'https://www.linkedin.com/in/luka-razmadze' },
  /** Free key from web3forms.com. Without it the form opens the visitor's mail app instead. */
  web3formsKey: process.env.NEXT_PUBLIC_WEB3FORMS_KEY ?? '',
} as const

/** What people write about. The first word of the subject line. */
export const topics = ['A website', 'Visual identity', 'An AI workflow', 'Something else'] as const

export const nav = [
  { label: 'Work', scene: 'work' },
  { label: 'Skills', scene: 'disciplines' },
  { label: 'About', scene: 'about' },
  { label: 'Contact', scene: 'contact' },
] as const
