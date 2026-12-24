import localFont from 'next/font/local'

export const cabinet = localFont({
  src: '../fonts/CabinetGrotesk-Variable.woff2',
  variable: '--font-cabinet',
  weight: '100 900',
  display: 'swap',
  preload: true,
  fallback: ['Helvetica Neue', 'Arial', 'sans-serif'],
})

export const switzer = localFont({
  src: '../fonts/Switzer-Variable.woff2',
  variable: '--font-switzer',
  weight: '100 900',
  display: 'swap',
  preload: true,
  fallback: ['Helvetica Neue', 'Arial', 'sans-serif'],
})
