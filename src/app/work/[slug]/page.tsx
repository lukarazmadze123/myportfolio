import type { Metadata } from 'next'
import { projectBySlug, projects } from '@/content/projects'
import { Case } from '@/scenes/case/Case'

type Props = { params: Promise<{ slug: string }> }

export const dynamicParams = false
export const generateStaticParams = () => projects.map(({ slug }) => ({ slug }))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const project = projectBySlug((await params).slug)!
  return {
    title: project.name,
    description: `${project.summary} ${project.role}.`,
    alternates: { canonical: `/work/${project.slug}/` },
  }
}

export default async function Page({ params }: Props) {
  const { slug } = await params
  const index = projects.findIndex((p) => p.slug === slug)
  return <Case project={projects[index]} next={projects[(index + 1) % projects.length]} />
}
