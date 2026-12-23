'use client'

import { useEffect, useRef, useState } from 'react'
import { Canvas as Fiber, useFrame, useThree } from '@react-three/fiber'
import { portrait } from '@/engine/debug'
import { head as state } from '@/engine/head'
import { stage } from '@/engine/stage'
import { loading } from '@/engine/loading'
import { onTick } from '@/engine/loop'
import { viewport } from '@/engine/viewport'
import { Head, loadHead } from './Head'
import { pickQuality, type Quality } from './quality'

function Renderer({ quality }: { quality: Quality }) {
  const gl = useThree((s) => s.gl)
  const size = useThree((s) => s.size)
  const advance = useThree((s) => s.advance)
  const head = useRef<Head | null>(null)
  const blank = useRef(false)

  useEffect(() => {
    let alive = true
    loading.set('code', 1)
    Promise.all([loadHead(quality, (p) => loading.set('model', p)), document.fonts.ready])
      .then(async ([parts]) => {
        if (!alive) return
        const instance = new Head(parts, quality)
        // Compile every material before the curtain goes up, so no scene stutters later.
        await gl.compileAsync(instance.scene, instance.camera)
        if (!alive) return instance.dispose()
        head.current = instance
        instance.warm(gl)
        // Lets scripts/stills.mjs photograph any pose with the real shaders.
        portrait.take = (pose) => {
          Object.assign(state, pose)
          instance.render(gl, 0)
          return gl.domElement.toDataURL('image/png')
        }
        loading.set('gpu', 1)
      })
      .catch((error: unknown) => {
        console.error(error)
        loading.fail()
      })
    return () => {
      alive = false
      head.current?.dispose()
      head.current = null
    }
  }, [gl, quality])

  useEffect(() => {
    head.current?.resize()
  }, [size])

  useEffect(() => onTick('gl', (time) => advance(time)), [advance])

  useFrame(({ clock }) => {
    if (!head.current) return
    if (stage.show === 'head' && head.current.visible) {
      head.current.render(gl, clock.elapsedTime)
      blank.current = false
      return
    }
    // Nothing to see: clear once, then stop drawing altogether.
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
  return (
    <Fiber
      frameloop="never"
      flat
      linear
      dpr={quality.dpr}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance', stencil: false }}
      style={{ width: viewport.w, height: viewport.h }}
      onCreated={({ gl }) => {
        gl.autoClear = false
        gl.setClearColor(0x000000, 0)
        gl.domElement.addEventListener('webglcontextlost', () => loading.fail())
      }}
    >
      <Renderer quality={quality} />
    </Fiber>
  )
}
