import { projects, type Project } from '@/content/projects'
import { Cake } from './Cake'
import { Journey } from './Journey'

const SCENES: Partial<Record<Project['scene'], React.ComponentType<{ project: Project }>>> = { cake: Cake, journey: Journey }

/** One world per project, in the order of the projects file. */
export function Work() {
  return projects.map((project) => {
    const Scene = SCENES[project.scene]
    return Scene && <Scene key={project.slug} project={project} />
  })
}
