import css from './Drawn.module.css'

/** For browsers without JavaScript: a photograph of the drawing. Nobody else downloads it. */
export function Drawn({ name }: { name: string }) {
  return (
    <noscript>
      <picture>
        <source media="(max-aspect-ratio: 1/1)" srcSet={`/stills/${name}-narrow.webp`} />
        <img className={css.picture} src={`/stills/${name}-wide.webp`} alt="" />
      </picture>
    </noscript>
  )
}
