import { useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'

type Which = 'start' | 'end'
interface Props {
  duration: number
  start: number
  end: number
  current: number
  onRange: (s: number, e: number, moved: Which) => void
  onSeek: (t: number) => void
}
const GAP = 0.1

export default function Timeline({ duration, start, end, current, onRange, onSeek }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const toTime = (x: number) => {
    const r = ref.current!.getBoundingClientRect()
    return Math.min(duration, Math.max(0, ((x - r.left) / r.width) * duration))
  }
  const pct = (t: number) => `${(t / duration) * 100}%`
  const set = (w: Which, t: number) =>
    w === 'start'
      ? onRange(Math.max(0, Math.min(t, end - GAP)), end, 'start')
      : onRange(start, Math.min(duration, Math.max(t, start + GAP)), 'end')

  const handle = (w: Which) => ({
    onPointerDown: (e: PointerEvent) => {
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) set(w, toTime(e.clientX))
    },
    onKeyDown: (e: KeyboardEvent) => {
      const step = e.shiftKey ? 1 : 0.1
      if (e.key === 'ArrowLeft') set(w, (w === 'start' ? start : end) - step)
      else if (e.key === 'ArrowRight') set(w, (w === 'start' ? start : end) + step)
      else return
      e.preventDefault()
    },
    role: 'slider',
    tabIndex: 0,
    'aria-label': w === 'start' ? 'Başlangıç zamanı' : 'Bitiş zamanı',
    'aria-valuemin': 0,
    'aria-valuemax': duration,
    'aria-valuenow': w === 'start' ? start : end,
  })

  return (
    <div className="tl" ref={ref} onPointerDown={(e) => onSeek(toTime(e.clientX))}>
      <div className="tl-track" />
      <div className="tl-sel" style={{ left: pct(start), width: pct(end - start) }} />
      <div className="tl-head" style={{ left: pct(current) }} />
      <div className="tl-h" style={{ left: pct(start) }} {...handle('start')} />
      <div className="tl-h" style={{ left: pct(end) }} {...handle('end')} />
    </div>
  )
}
