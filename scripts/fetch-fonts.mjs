/**
 * Cabinet Grotesk and Switzer come from Fontshare under the ITF Free Font License.
 * It allows self-hosting on your own site but not redistribution, and a public
 * git repository counts as redistribution. So the two files are git-ignored and
 * this script fetches the official packages when they are missing.
 *
 * Runs on its own before `npm run dev` and `npm run build`.
 */
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/fonts')
const FONTS = [
  { slug: 'cabinet-grotesk', file: 'CabinetGrotesk-Variable.woff2' },
  { slug: 'switzer', file: 'Switzer-Variable.woff2' },
]

/** Reads one entry out of a zip through its central directory. */
function unzip(zip, name) {
  let end = zip.length - 22
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--
  let at = zip.readUInt32LE(end + 16)
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    const method = zip.readUInt16LE(at + 10)
    const size = zip.readUInt32LE(at + 20)
    const nameLength = zip.readUInt16LE(at + 28)
    const local = zip.readUInt32LE(at + 42)
    const entry = zip.toString('utf8', at + 46, at + 46 + nameLength)
    if (entry.endsWith(`/${name}`)) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const data = zip.subarray(start, start + size)
      return method === 8 ? inflateRawSync(data) : data
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  throw new Error(`${name} is not in the archive`)
}

await mkdir(DIR, { recursive: true })
await Promise.all(
  FONTS.filter(({ file }) => !existsSync(path.join(DIR, file))).map(async ({ slug, file }) => {
    const res = await fetch(`https://api.fontshare.com/v2/fonts/download/${slug}`)
    if (!res.ok) throw new Error(`Fontshare answered ${res.status} for ${slug}`)
    await writeFile(path.join(DIR, file), unzip(Buffer.from(await res.arrayBuffer()), file))
    console.log(`fetched ${file}`)
  }),
)
