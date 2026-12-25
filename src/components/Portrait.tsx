/**
 * For the page without motion: the bust, its shadow and the light on the wall, laid over the same wall. Where he
 * stands depends on the words above him, so there is a picture for every shape of screen. `scripts/stills.mjs` takes them.
 */
export function Portrait({ name, className }: { name: 'opening' | 'end'; className: string }) {
  return (
    <picture className={className}>
      <source media="(max-aspect-ratio: 1/2)" srcSet={`/stills/${name}-narrow.webp`} />
      <source media="(max-aspect-ratio: 2/3)" srcSet={`/stills/${name}-short.webp`} />
      <source media="(max-aspect-ratio: 1/1)" srcSet={`/stills/${name}-tablet.webp`} />
      <img src={`/stills/${name}-wide.webp`} alt="" loading="lazy" decoding="async" />
    </picture>
  )
}
