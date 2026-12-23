import localFont from 'next/font/local'

export const boska = localFont({
  src: '../fonts/Boska-Variable.woff2',
  variable: '--font-boska',
  weight: '200 900',
  display: 'swap',
  preload: true,
  fallback: ['Georgia', 'serif'],
})

export const switzer = localFont({
  src: '../fonts/Switzer-Variable.woff2',
  variable: '--font-switzer',
  weight: '100 900',
  display: 'swap',
  preload: true,
  fallback: ['Helvetica Neue', 'Arial', 'sans-serif'],
})
