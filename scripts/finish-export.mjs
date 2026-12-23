/**
 * Runs after `next build`. On Windows Next.js 16.5 writes the prefetch files of nested routes into
 * folders (`__next.work\$d$slug\__PAGE__.txt`), but the site asks for `__next.work.$d$slug.__PAGE__.txt`.
 * This puts them where they are expected. Elsewhere there is nothing to move.
 */
import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs'
import path from 'node:path'

let moved = 0
function flatten(folder, prefix, home) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const from = path.join(folder, entry.name)
    const name = `${prefix}.${entry.name}`
    if (entry.isDirectory()) flatten(from, name, home)
    else {
      renameSync(from, path.join(home, name))
      moved++
    }
  }
}
function visit(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const inside = path.join(folder, entry.name)
    if (entry.name.startsWith('__next.')) {
      flatten(inside, entry.name, folder)
      rmSync(inside, { recursive: true })
    } else if (entry.name !== '_next') visit(inside)
  }
}
if (existsSync('out')) visit('out')
if (moved) console.log(`Moved ${moved} prefetch files to where the site looks for them.`)
