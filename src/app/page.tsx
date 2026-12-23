import { Disciplines } from '@/scenes/Disciplines'
import { Opening } from '@/scenes/Opening'
import { Work } from '@/scenes/work/Work'

export default function Home() {
  return (
    <main>
      <Opening />
      <Disciplines />
      <Work />
    </main>
  )
}
