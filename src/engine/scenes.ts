import { director } from './director'

/** "work" is a group of scenes: it means the first project. */
export function resolveScene(id: string) {
  if (director.has(id)) return id
  for (const key of director.scenes.keys()) if (key.startsWith(`${id}-`)) return key
  return null
}
