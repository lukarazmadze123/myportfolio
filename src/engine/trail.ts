import type { Place } from './director'

/**
 * Steps through the browser's history. `steppedTo` is the address the last one led to, until the story is left again.
 * It has to listen before the router does, which answers the same event by drawing the page at once.
 * That is why the shell loads this module and not only the page that asks.
 */
export const trail = { steppedTo: '' }

if (typeof window !== 'undefined') window.addEventListener('popstate', () => (trail.steppedTo = location.href))

type WithNavigation = Window & { navigation?: { currentEntry?: { key: string } | null } }

/** Names one entry of the history. Browsers without the Navigation API share a single name, which is right for one step back. */
export const entryKey = () => (window as WithNavigation).navigation?.currentEntry?.key ?? 'last'

/** Where the story was left, for every entry of the history. */
export const places = new Map<string, Place>()
