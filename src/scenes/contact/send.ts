import { site } from '@/config/site'

export interface Letter {
  name: string
  email: string
  topic: string
  message: string
}

const subject = (l: Letter) => `${l.topic}: ${l.name}`

/** The same letter for the visitor's own mail app, when the form cannot send it. */
export const mailto = (l: Letter) =>
  `mailto:${site.email}?subject=${encodeURIComponent(subject(l))}&body=${encodeURIComponent(`${l.message}\n\n${l.name}\n${l.email}`)}`

/** Web3Forms delivers it to the inbox the key was made for. Throws when it was not accepted. */
export async function send(letter: Letter, trap: boolean) {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), 15000)
  try {
    const response = await fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ access_key: site.web3formsKey, subject: subject(letter), from_name: letter.name, botcheck: trap, ...letter }),
      signal: stop.signal,
    })
    const answer = (await response.json()) as { success?: boolean }
    if (!response.ok || !answer.success) throw new Error(`Web3Forms answered ${response.status}`)
  } finally {
    clearTimeout(timer)
  }
}

/** One sentence per field that still needs something. */
export function check(letter: Letter): Partial<Record<keyof Letter, string>> {
  const wrong: Partial<Record<keyof Letter, string>> = {}
  if (!letter.name.trim()) wrong.name = 'Please tell me your name.'
  if (!letter.email.trim()) wrong.email = 'I need an address to answer to.'
  else if (!/^\S+@\S+\.\S{2,}$/.test(letter.email.trim())) wrong.email = 'This address looks incomplete.'
  if (!letter.message.trim()) wrong.message = 'Please write a few words.'
  return wrong
}
