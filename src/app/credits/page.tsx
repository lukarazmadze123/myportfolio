import type { Metadata } from 'next'
import { Credits } from '@/scenes/credits/Credits'

export const metadata: Metadata = {
  title: 'Credits',
  description: 'The open data, the scan of David and the type behind this site, and their licences.',
  alternates: { canonical: '/credits/' },
}

export default function Page() {
  return <Credits />
}
