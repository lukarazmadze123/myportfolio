import { existsSync } from 'node:fs'
import type { Metadata } from 'next'
import { site } from '@/config/site'
import { projectBySlug, projects } from '@/content/projects'
import { Case } from '@/scenes/case/Case'

type Props = { params: Promise<{ slug: string }> }

export const dynamicParams = false
export const generateStaticParams = () => projects.map(({ slug }) => ({ slug }))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const project = projectBySlug((await params).slug)!
  const description = `${project.summary} ${project.role} by ${site.name}.`
  const url = `/work/${project.slug}/`
  // A new project borrows the picture of the first page until `npm run stills -- social` has taken its own.
  const own = existsSync(`public/social/${project.slug}.jpg`)
  const images = [{ url: `/social/${own ? project.slug : 'home'}.jpg`, width: 1200, height: 630, alt: own ? `${project.name}, a project by ${site.name}` : site.name }]
  return {
    title: project.name,
    description,
    alternates: { canonical: url },
    openGraph: { type: 'article', siteName: site.name, title: project.name, description, url, images },
    twitter: { card: 'summary_large_image', title: project.name, description, images },
  }
}

export default async function Page({ params }: Props) {
  const { slug } = await params
  const index = projects.findIndex((p) => p.slug === slug)
  return <Case project={projects[index]} next={projects[(index + 1) % projects.length]} />
}
