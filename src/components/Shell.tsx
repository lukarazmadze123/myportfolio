'use client'

import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { Header } from './Header'
import { exposeDebug } from '@/engine/debug'
import { dot } from '@/engine/dot'
import { intro } from '@/engine/intro'
import { loading } from '@/engine/loading'
import { onTick, remeasure, startLoop } from '@/engine/loop'
import { viewport } from '@/engine/viewport'

const Canvas = dynamic(() => import('@/gl/Canvas'), { ssr: false })

/** Lives above the pages, so the canvas, the scroll and the dot survive route changes. */
export function Shell({ children }: { children: React.ReactNode }) {
  const home = usePathname() === '/'
  const [canvas, setCanvas] = useState(false)
  const dotRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const stop = startLoop()
    exposeDebug()
    remeasure()
    return stop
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
    let front: boolean | null = null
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
      if (front !== p.front) {
        front = p.front
        el.style.zIndex = front ? 'var(--z-dot)' : 'var(--z-dot-back)'
      }
    })
  }, [])

  return (
    <>
      <Header />
      {children}
      <div className="canvas" ref={canvasRef} aria-hidden="true">
        {canvas && <Canvas />}
      </div>
      <div className="ring" data-ring aria-hidden="true" />
      <div className="dot" ref={dotRef} aria-hidden="true" />
    </>
  )
}
