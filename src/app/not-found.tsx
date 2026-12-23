import type { Metadata } from 'next'
import { Lost } from '@/scenes/lost/Lost'

export const metadata: Metadata = { title: 'Nothing here' }

export default function NotFound() {
  return <Lost />
}
