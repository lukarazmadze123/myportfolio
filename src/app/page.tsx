import type { Metadata } from 'next'
import { site } from '@/config/site'
import { About } from '@/scenes/about/About'
import { Arrival } from '@/scenes/Arrival'
import { Contact } from '@/scenes/contact/Contact'
import { Disciplines } from '@/scenes/Disciplines'
import { End } from '@/scenes/End'
import { Opening } from '@/scenes/Opening'
import { Work } from '@/scenes/work/Work'

export const metadata: Metadata = { alternates: { canonical: '/' } }

/** Tells search engines that this page is about a person, and which profile is the same person. */
const person = {
  '@context': 'https://schema.org',
  '@type': 'Person',
  name: site.name,
  url: site.url,
  description: site.description,
  jobTitle: ['Web developer', 'Graphic designer', 'Prompt engineer'],
  address: { '@type': 'PostalAddress', addressLocality: 'Tbilisi', addressCountry: 'GE' },
  sameAs: [site.linkedin.href],
}

export default function Home() {
  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(person).replace(/</g, '\\u003c') }} />
      <Opening />
      <Disciplines />
      <Work />
      <About />
      <Contact />
      <End />
      <Arrival />
    </main>
  )
}
