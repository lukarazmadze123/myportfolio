import { projects, type Project } from '@/content/projects'
import { Cake } from './Cake'
import { Journey } from './Journey'
import { Prompt } from './Prompt'
import { Wall } from './Wall'

const SCENES: Record<Project['scene'], React.ComponentType<{ project: Project }>> = { cake: Cake, journey: Journey, prompt: Prompt, generic: Wall }

/** One world per project, in the order of the projects file. */
export function Work() {
  return projects.map((project) => {
    const Scene = SCENES[project.scene]
    return <Scene key={project.slug} project={project} />
  })
}
