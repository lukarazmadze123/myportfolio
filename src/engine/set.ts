/**
 * Sets attributes of an SVG part, but only those that change. The browser lays the part out and paints it again
 * for every attribute that is set, even to the value it already has.
 */
export function set(el: Element, values: Record<string, string | number>) {
  for (const name in values) {
    const value = values[name]
    const next = typeof value === 'number' ? value.toFixed(2) : value
    if (el.getAttribute(name) !== next) el.setAttribute(name, next)
  }
}
