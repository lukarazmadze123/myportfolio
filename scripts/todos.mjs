/**
 * Lists what is still open before the site goes live: facts only Luka knows, missing screenshots,
 * settings that have not been made. Runs after every build. It only reminds, it never stops a build.
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

for (const file of ['.env.local', '.env.production', '.env']) {
  try {
    process.loadEnvFile(file)
  } catch {
    // Not there, which is fine.
  }
}

const open = []
try {
  // Node reads TypeScript by itself since 22.18. Older versions skip the list.
  const { projects, isTodo } = await import('../src/content/projects.ts')
  const { site, siteTodos } = await import('../src/config/site.ts')
  if (/localhost|example\.com/.test(site.url)) open.push('NEXT_PUBLIC_SITE_URL is not set: link previews and the sitemap point to localhost')
  const unset = ['RESEND_API_KEY', 'CONTACT_TO_EMAIL', 'CONTACT_FROM_EMAIL'].filter((name) => !process.env[name])
  if (unset.length) open.push(`${unset.join(', ')} not set: the form opens the mail app instead of sending`)
  if (/@resend\.dev$/.test(process.env.CONTACT_FROM_EMAIL ?? '')) open.push('The contact form sends from onboarding@resend.dev, which only delivers to the owner of the Resend account')
  open.push(...siteTodos)
  for (const project of projects) {
    const { problem, work, result } = project.study
    for (const part of [project.url, ...problem, ...work, ...result]) if (isTodo(part)) open.push(part.todo)
    const missing = project.screens.filter((s) => !s.src || !existsSync(path.join('public/projects', project.slug, s.src))).map((s) => s.title)
    if (missing.length) open.push(`${project.name}: screenshots for ${missing.join(', ')} (public/projects/${project.slug}/)`)
    if (!existsSync(`public/social/${project.slug}.jpg`)) open.push(`${project.name}: a picture for link previews (npm run stills -- social)`)
  }
} catch (error) {
  console.log(`Could not read the content files (${error.code ?? error.message}). Node 22.18 or newer can.`)
}

const heavy = []
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name)
    const info = statSync(file)
    if (info.isDirectory()) walk(file)
    else if (info.size > 3_000_000) heavy.push(`${file} weighs ${(info.size / 1e6).toFixed(1)} MB and would be uploaded with the site`)
  }
}
walk('public')
open.push(...heavy)

if (open.length) console.log(`\nStill open before going live:\n${open.map((line) => `  - ${line}`).join('\n')}\n`)
else console.log('\nNothing is open. The site can go live.\n')
