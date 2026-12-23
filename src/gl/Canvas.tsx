'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { PerformanceMonitor } from '@react-three/drei/core/PerformanceMonitor'
import { Canvas as Fiber, useFrame, useThree } from '@react-three/fiber'
import { portrait } from '@/engine/debug'
import { head as state } from '@/engine/head'
import { breathe } from '@/engine/breathe'
import { headIsOn } from '@/engine/stage'
import { loading } from '@/engine/loading'
import { onTick } from '@/engine/loop'
import { viewport } from '@/engine/viewport'
import { Head } from './Head'
import { pickQuality, type Quality } from './quality'
import { buildShape, loadHead } from './shape'
import { Spots } from './spots'
import { Studio } from './Studio'

function Renderer({ quality, onReady }: { quality: Quality; onReady: () => void }) {
  const gl = useThree((s) => s.gl)
  const size = useThree((s) => s.size)
  const advance = useThree((s) => s.advance)
  const head = useRef<Head | null>(null)
  const blank = useRef(false)

  useEffect(() => {
    let alive = true
    const studio = new Studio(quality)

    /** Everything heavy happens behind the curtain, and what does not need the model happens while it loads. */
    async function prepare() {
      loading.set('code', 1)
      const spots = new Spots(gl)
      const compiled = studio.compile(gl)
      const [parts] = await Promise.all([loadHead(quality, (p) => loading.set('model', p)), document.fonts.ready])
      await breathe()
      await spots.bake(parts.surface)
      const shape = await buildShape(parts, quality.glyphs)
      if (!alive) return
      const instance = new Head(shape, studio)
      await compiled
      await breathe()
      if (!alive) return instance.dispose()
      head.current = instance
      instance.warm(gl)
      // Lets scripts/stills.mjs photograph any pose with the real shaders.
      portrait.take = (pose) => {
        Object.assign(state, pose)
        instance.render(gl, 0, true)
        return gl.domElement.toDataURL('image/png')
      }
      loading.set('gpu', 1)
      onReady()
    }
    prepare().catch((error: unknown) => {
      if (!alive) return
      console.error(error)
      loading.fail()
    })
    return () => {
      alive = false
      if (head.current) head.current.dispose()
      else studio.dispose()
      head.current = null
    }
  }, [gl, onReady, quality])

  useEffect(() => {
    head.current?.resize()
  }, [size])

  // Behind the worlds there is nothing to see: clear once, then WebGL rests altogether.
  useEffect(() => onTick('gl', (time) => (headIsOn() || !blank.current) && advance(time)), [advance])

  useFrame(({ clock }) => {
    if (!head.current) return
    if (headIsOn() && head.current.visible) {
      head.current.render(gl, clock.elapsedTime, blank.current)
      blank.current = false
      return
    }
    if (!blank.current) {
      gl.setRenderTarget(null)
      gl.clear()
      blank.current = true
    }
  }, 1)

  return null
}

export default function Canvas() {
  const [quality] = useState(pickQuality)
  const [dpr, setDpr] = useState(quality.dpr)
  const [watching, setWatching] = useState(false)
  // Loading and the first light are not a fair test of the machine.
  const ready = useCallback(() => void window.setTimeout(setWatching, 3000, true), [])
  return (
    <Fiber
      frameloop="never"
      flat
      linear
      dpr={dpr}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance', stencil: false }}
      // The picture never takes a click away from the page.
      style={{ width: viewport.w, height: viewport.h, pointerEvents: 'none' }}
      onCreated={({ gl }) => {
        gl.autoClear = false
        gl.setClearColor(0x000000, 0)
        // The system may take the graphics card away for a moment. Only if it keeps it the pictures take over.
        let lost = 0
        gl.domElement.addEventListener('webglcontextlost', () => (lost = window.setTimeout(() => loading.fail(), 4000)))
        gl.domElement.addEventListener('webglcontextrestored', () => window.clearTimeout(lost))
      }}
    >
      <Renderer quality={quality} onReady={ready} />
      {/* Too slow for a second: fewer pixels. It never goes back up, a picture that changes its mind is worse than a soft one. */}
      {watching && (
        <PerformanceMonitor ms={250} iterations={4} bounds={() => [50, 1000]} onDecline={() => setDpr((now) => Math.max(quality.dpr * 0.55, now * 0.84))} />
      )}
    </Fiber>
  )
}
