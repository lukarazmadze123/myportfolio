import type { Metadata, Viewport } from 'next'
import { Shell } from '@/components/Shell'
import { site } from '@/config/site'
import { boska, switzer } from './fonts'
import './globals.css'

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: site.title, template: `%s, ${site.name}` },
  description: site.description,
}

export const viewport: Viewport = {
  themeColor: '#060505',
  colorScheme: 'dark',
}

/** Runs before the first paint: chooses between the scrolling story and the composed stills. */
const boot = `(function(d){var m=matchMedia('(prefers-reduced-motion: reduce)');d.classList.add('js');if(!m.matches)d.classList.add('motion');m.addEventListener('change',function(){location.reload()})})(document.documentElement)`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${boska.variable} ${switzer.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: boot }} />
      </head>
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  )
}
