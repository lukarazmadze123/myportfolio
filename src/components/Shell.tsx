'use client'

import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { Component, Fragment, useEffect, useLayoutEffect, useRef, useState, ViewTransition, type ReactNode } from 'react'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { Header } from './Header'
import { canDraw } from '@/engine/canDraw'
import { exposeDebug } from '@/engine/debug'
import { director } from '@/engine/director'
import { dot } from '@/engine/dot'
import { startFocusGuide } from '@/engine/focus'
import { head } from '@/engine/head'
import { intro } from '@/engine/intro'
import { loading } from '@/engine/loading'
import { onTick, remeasure, startLoop } from '@/engine/loop'
import '@/engine/trail'
import { runRehearsal } from '@/engine/rehearse'
import { stage } from '@/engine/stage'
import { viewport } from '@/engine/viewport'

const loadCanvas = () => import('@/gl/stone').then((stone) => stone.loadCanvas())
const Canvas = dynamic(loadCanvas, { ssr: false })

/** If the 3D breaks, it must not take the page down with it. */
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() {
    return { broken: true }
  }
  componentDidCatch() {
    loading.fail()
  }
  render() {
    return this.state.broken ? null : this.props.children
  }
}

/** Lives above the pages, so the canvas, the scroll and the dot survive route changes. */
export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname()
  const home = path === '/'
  const [turn, setTurn] = useState({ path, count: 0 })
  if (turn.path !== path) setTurn({ path, count: turn.count + 1 })
  const [canvas, setCanvas] = useState(false)
  /** The story was stopped because the bust cannot be drawn on this machine. */
  const [stopped, setStopped] = useState(false)
  const here = useRef<string | undefined>(undefined)
  const dotRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const wallRef = useRef<HTMLDivElement>(null)
  const shadeRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const stop = startLoop()
    const release = viewport.still ? undefined : startFocusGuide()
    exposeDebug()
    remeasure()
    if (stopped && here.current) document.getElementById(here.current)?.scrollIntoView()
    return () => {
      release?.()
      stop()
    }
  }, [stopped])

  // Without him the story would have a hole in the middle. The composed pictures have him, so they take over.
  useEffect(
    () =>
      loading.subscribe(() => {
        if (!loading.failed || viewport.still) return
        here.current = director.y > viewport.h * 0.5 ? director.current()?.id : undefined
        document.documentElement.classList.remove('motion')
        setCanvas(false)
        setStopped(true)
      }),
    [],
  )

  useEffect(() => {
    void document.fonts.ready.then(async () => {
      loading.set('fonts', 1)
      ScrollTrigger.refresh()
      if (!viewport.still && !intro.played) await runRehearsal()
      loading.set('scenes', 1)
    })
  }, [])

  // The case studies live without the bust, so nobody who lands there has to download it.
  useEffect(() => {
    if (viewport.still || !home) return
    let alive = true
    const start = async () => {
      if (!alive) return
      // Nearly everybody can see him, so three.js does not wait for the answer.
      loadCanvas().catch(() => undefined)
      const yes = await canDraw()
      if (!alive) return
      if (yes) setCanvas(true)
      else loading.fail()
    }
    // First the page, then the 3D: the headline should never wait for three.js.
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 120))
    const raf = requestAnimationFrame(() => idle(start))
    return () => {
      alive = false
      cancelAnimationFrame(raf)
    }
  }, [home])

  useEffect(() => {
    const el = dotRef.current!
    const tile = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tile'))
    let layer = ''
    let hot = 0
    let light = -1
    let dark = -1
    let moved = -1
    return onTick('dot', () => {
      if (light !== intro.light) {
        light = intro.light
        canvasRef.current!.style.opacity = String(light)
      }
      // What the canvas does not light lies in the shade: before he is there, and on pages without him.
      const shade = stage.away ? 1 : 1 - light
      if (dark !== shade) {
        dark = shade
        shadeRef.current!.style.opacity = String(shade * 0.54)
      }
      const up = (head.pan * viewport.h) % tile
      if (moved !== up) {
        moved = up
        wallRef.current!.style.transform = `translate3d(0, ${-up.toFixed(2)}px, 0)`
      }
      const p = dot.pose
      const d = p.r * 2
      el.style.width = el.style.height = `${d.toFixed(2)}px`
      el.style.transform = `translate(${(p.x - p.r).toFixed(2)}px, ${(p.y - p.r).toFixed(2)}px) rotate(${p.rot.toFixed(4)}rad) scale(${p.sx.toFixed(4)}, ${p.sy.toFixed(4)})`
      const next = p.over ? 'var(--z-flight)' : p.front ? 'var(--z-dot)' : 'var(--z-dot-back)'
      if (layer !== next) el.style.zIndex = layer = next
      const warmth = p.hot ?? 0
      if (hot !== warmth) {
        hot = warmth
        el.style.setProperty('--hot', `${(hot * 100).toFixed(1)}%`)
      }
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
      <div className="wall" ref={wallRef} aria-hidden="true" />
      <div className="shade" ref={shadeRef} aria-hidden="true" />
      <Fragment key={stopped ? 'still' : 'story'}>{children}</Fragment>
      <div className="canvas" ref={canvasRef} hidden={!home} aria-hidden="true">
        {canvas && (
          <Guard>
            <Canvas />
          </Guard>
        )}
      </div>
      {home && <div className="sill ledge" aria-hidden="true" />}
      <div className="ring" data-ring aria-hidden="true" />
      <div className="dot" ref={dotRef} aria-hidden="true" />
    </>
  )
}
