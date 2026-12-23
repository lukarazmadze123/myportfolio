import { About } from '@/scenes/about/About'
import { Contact } from '@/scenes/contact/Contact'
import { Disciplines } from '@/scenes/Disciplines'
import { Opening } from '@/scenes/Opening'
import { Work } from '@/scenes/work/Work'

export default function Home() {
  return (
    <main>
      <Opening />
      <Disciplines />
      <Work />
      <About />
      <Contact />
    </main>
  )
}
