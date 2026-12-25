import type { Metadata, Viewport } from 'next'
import { Shell } from '@/components/Shell'
import { site } from '@/config/site'
import { cherry, dachi, holtwood, iceberg, spicy } from './fonts'
import './globals.css'

const cover = [{ url: '/social/home.jpg', width: 1200, height: 630, alt: 'Digital craft. Built with intent. Michelangelo’s David looks at the headline.' }]

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: site.title, template: `%s, ${site.name}` },
  description: site.description,
  applicationName: site.name,
  authors: [{ name: site.name, url: site.url }],
  creator: site.name,
  openGraph: { type: 'website', siteName: site.name, title: site.title, description: site.description, url: '/', locale: 'en_US', images: cover },
  twitter: { card: 'summary_large_image', title: site.title, description: site.description, images: cover },
  // Numbers and places on this site are not telephone numbers.
  formatDetection: { telephone: false, address: false, email: false },
}

export const viewport: Viewport = {
  themeColor: '#2c4a3f',
  colorScheme: 'dark',
}

/** Runs before the first paint: chooses between the scrolling story and the composed stills. */
const boot = `(function(d){var m=matchMedia('(prefers-reduced-motion: reduce)');d.classList.add('js');if(!m.matches)d.classList.add('motion');m.addEventListener('change',function(){location.reload()})})(document.documentElement)`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={[dachi, cherry, spicy, holtwood, iceberg].map((font) => font.variable).join(' ')} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: boot }} />
      </head>
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  )
}
