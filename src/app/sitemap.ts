import type { MetadataRoute } from 'next'
import { site } from '@/config/site'
import { projects } from '@/content/projects'

export const dynamic = 'force-static'

export default function sitemap(): MetadataRoute.Sitemap {
  const at = (path: string) => new URL(path, site.url).href
  return [{ url: at('/'), priority: 1 }, ...projects.map(({ slug }) => ({ url: at(`/work/${slug}/`), priority: 0.8 })), { url: at('/credits/'), priority: 0.2 }]
}
