import { useSyncExternalStore } from 'react'

/** Whether a letter has just left. The page ends with a thank you then. */
let sent = false
const readers = new Set<() => void>()

export const post = {
  set(value: boolean) {
    if (sent === value) return
    sent = value
    for (const read of readers) read()
  },
  subscribe(read: () => void) {
    readers.add(read)
    return () => void readers.delete(read)
  },
}

export const useSent = () =>
  useSyncExternalStore(
    post.subscribe,
    () => sent,
    () => false,
  )
