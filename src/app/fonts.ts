import localFont from 'next/font/local'

/*
 * Titles are set in Dachi The Lynx. Its letters are all capitals, tall and wide: size-adjust brings them to the
 * measure the layouts were drawn for. The little text is shared out between four faces, one for each kind of work
 * (see --text, --ui, --label and --detail in globals.css), and each is brought to a similar width the same way.
 * Each has a single weight, declared here as all of them, so the browser never thickens one on its own.
 * Next reads these calls when it builds, so every value is written out.
 */
export const dachi = localFont({
  src: '../fonts/DachiTheLynx.otf',
  variable: '--font-dachi',
  weight: '100 900',
  display: 'swap',
  adjustFontFallback: false,
  declarations: [{ prop: 'size-adjust', value: '70%' }],
})

export const cherry = localFont({
  src: '../fonts/CherryCreamSoda.woff2',
  variable: '--font-cherry',
  weight: '100 900',
  display: 'swap',
  adjustFontFallback: false,
  declarations: [{ prop: 'size-adjust', value: '92%' }],
})

export const spicy = localFont({
  src: '../fonts/SpicyRice.woff2',
  variable: '--font-spicy',
  weight: '100 900',
  display: 'swap',
  adjustFontFallback: false,
  declarations: [{ prop: 'size-adjust', value: '102%' }],
})

export const holtwood = localFont({
  src: '../fonts/HoltwoodOneSC.woff2',
  variable: '--font-holtwood',
  weight: '100 900',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: 'size-adjust', value: '80%' }],
})

export const iceberg = localFont({
  src: '../fonts/Iceberg.woff2',
  variable: '--font-iceberg',
  weight: '100 900',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: 'size-adjust', value: '108%' }],
})
