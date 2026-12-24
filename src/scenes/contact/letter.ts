/** What the contact form asks for. The page and the server check it by the same rules. */
export interface Letter {
  name: string
  email: string
  topic: string
  message: string
}

/** The longest answers, in characters. */
export const LIMITS: Record<keyof Letter, number> = { name: 100, email: 200, topic: 40, message: 4000 }

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/

export const subject = (l: Letter) => `${l.topic}: ${l.name}`

/** One sentence per field that still needs something. */
export function check(letter: Letter): Partial<Record<keyof Letter, string>> {
  const wrong: Partial<Record<keyof Letter, string>> = {}
  if (!letter.name.trim()) wrong.name = 'Please tell me your name.'
  if (!letter.email.trim()) wrong.email = 'I need an address to answer to.'
  else if (!EMAIL.test(letter.email.trim())) wrong.email = 'This address looks incomplete.'
  if (!letter.message.trim()) wrong.message = 'Please write a few words.'
  return wrong
}
