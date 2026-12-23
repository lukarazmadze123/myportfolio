'use client'

import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { useEffect, useLayoutEffect, useRef, useState, ViewTransition } from 'react'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { Header } from './Header'
import { exposeDebug } from '@/engine/debug'
import { dot } from '@/engine/dot'
import { startFocusGuide } from '@/engine/focus'
import { intro } from '@/engine/intro'
import { loading } from '@/engine/loading'
import { onTick, remeasure, startLoop } from '@/engine/loop'
import '@/engine/trail'
import { viewport } from '@/engine/viewport'

const Canvas = dynamic(() => import('@/gl/Canvas'), { ssr: false })

/** Lives above the pages, so the canvas, the scroll and the dot survive route changes. */
export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname()
  const home = path === '/'
  const [turn, setTurn] = useState({ path, count: 0 })
  if (turn.path !== path) setTurn({ path, count: turn.count + 1 })
  const [canvas, setCanvas] = useState(false)
  const dotRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const stop = startLoop()
    const release = viewport.reduced ? undefined : startFocusGuide()
    exposeDebug()
    remeasure()
    return () => {
      release?.()
      stop()
    }
  }, [])

  useEffect(() => {
    void document.fonts.ready.then(() => {
      loading.set('fonts', 1)
      ScrollTrigger.refresh()
    })
  }, [])

  // The case studies live without David, so nobody who lands there has to download him.
  useEffect(() => {
    if (viewport.reduced || !home) return
    let raf = 0
    // First the page, then the 3D: the headline should never wait for three.js.
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 120))
    raf = requestAnimationFrame(() => idle(() => setCanvas(true)))
    return () => cancelAnimationFrame(raf)
  }, [home])

  useEffect(() => {
    const el = dotRef.current!
    let layer = ''
    let light = -1
    return onTick('dot', () => {
      if (light !== intro.light) {
        light = intro.light
        canvasRef.current!.style.opacity = String(light)
      }
      const p = dot.pose
      const d = p.r * 2
      el.style.width = el.style.height = `${d.toFixed(2)}px`
      el.style.transform = `translate(${(p.x - p.r).toFixed(2)}px, ${(p.y - p.r).toFixed(2)}px) rotate(${p.rot.toFixed(4)}rad) scale(${p.sx.toFixed(4)}, ${p.sy.toFixed(4)})`
      const next = p.over ? 'var(--z-flight)' : p.front ? 'var(--z-dot)' : 'var(--z-dot-back)'
      if (layer !== next) el.style.zIndex = layer = next
    })
  }, [])

  return (
    <>
      <Header />
      {/* React animates the whole page only if something besides the named elements has changed its size.
          This sliver does so with every change of page, so the next one can open out of the dot. */}
      <ViewTransition default="none" update="turn">
        <div style={{ width: 1 + (turn.count % 2) }} />
      </ViewTransition>
      {children}
      <div className="canvas" ref={canvasRef} hidden={!home} aria-hidden="true">
        {canvas && <Canvas />}
      </div>
      <div className="ring" data-ring aria-hidden="true" />
      <div className="dot" ref={dotRef} aria-hidden="true" />
    </>
  )
}
