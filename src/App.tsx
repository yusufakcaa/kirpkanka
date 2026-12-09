import { useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import Timeline from './Timeline'
import { extOf, getFFmpeg, trimCopy } from './ffmpeg'
import { fmt, fmtSize, parseTime } from './utils'

const EXTS = ['mp4', 'mov', 'mkv']
const MAX_BYTES = 2 * 1024 ** 3 // FFmpeg.wasm bellek sınırı

function TimeField({ label, value, onCommit }: { label: string; value: number; onCommit: (n: number) => void }) {
  const [t, setT] = useState(fmt(value))
  useEffect(() => setT(fmt(value)), [value])
  const commit = () => {
    const n = parseTime(t)
    if (n === null) setT(fmt(value))
    else onCommit(n)
  }
  return (
    <label className="field">
      <span>{label}</span>
      <input
        value={t}
        inputMode="decimal"
        onChange={(e) => setT(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  )
}

export default function App() {
  const [file, setFile] = useState<File | null>(null)
  const [src, setSrc] = useState('')
  const [dur, setDur] = useState(0)
  const [start, setStart] = useState(0)
  const [end, setEnd] = useState(0)
  const [cur, setCur] = useState(0)
  const [busy, setBusy] = useState(false)
  const [prog, setProg] = useState(0)
  const [out, setOut] = useState<{ url: string; name: string; size: number } | null>(null)
  const [err, setErr] = useState('')
  const [over, setOver] = useState(false)
  const [thanks, setThanks] = useState(false)
  const [modal, setModal] = useState<'closed' | 'open' | 'closing'>('closed')
  const sparks = useMemo(
    () => Array.from({ length: 26 }, () => ({ l: Math.random() * 100, s: 2 + Math.random() * 4, d: 14 + Math.random() * 18, dl: -Math.random() * 32, x: (Math.random() - 0.5) * 160 })),
    [],
  )
  const video = useRef<HTMLVideoElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const endRef = useRef(0)
  endRef.current = end

  // Mouse'u yumuşak takip eden ışık + cam yüzeylerde yansıma / hafif eğim
  useEffect(() => {
    const root = document.documentElement
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let tx = innerWidth / 2, ty = innerHeight / 3, x = tx, y = ty, raf = 0
    const loop = () => {
      x += (tx - x) * 0.08
      y += (ty - y) * 0.08
      root.style.setProperty('--mx', x.toFixed(1) + 'px')
      root.style.setProperty('--my', y.toFixed(1) + 'px')
      raf = requestAnimationFrame(loop)
    }
    if (!still) loop()
    const move = (e: PointerEvent) => {
      tx = e.clientX
      ty = e.clientY
      const g = (e.target as Element).closest?.('.glass') as HTMLElement | null
      if (!g) return
      const r = g.getBoundingClientRect()
      const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height
      g.style.setProperty('--gx', px * 100 + '%')
      g.style.setProperty('--gy', py * 100 + '%')
      if (!still) {
        g.style.setProperty('--ry', (px - 0.5) * 7 + 'deg')
        g.style.setProperty('--rx', (0.5 - py) * 7 + 'deg')
      }
    }
    const out = (e: PointerEvent) => {
      const g = (e.target as Element).closest?.('.glass') as HTMLElement | null
      if (g && !g.contains(e.relatedTarget as Node)) {
        g.style.setProperty('--rx', '0deg')
        g.style.setProperty('--ry', '0deg')
      }
    }
    addEventListener('pointermove', move)
    addEventListener('pointerout', out)
    return () => {
      cancelAnimationFrame(raf)
      removeEventListener('pointermove', move)
      removeEventListener('pointerout', out)
    }
  }, [])

  const closeModal = () => {
    setModal('closing')
    setTimeout(() => setModal('closed'), 260)
  }
  useEffect(() => {
    if (modal !== 'open') return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && closeModal()
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [modal])

  const clearOut = () => {
    if (out) URL.revokeObjectURL(out.url)
    setOut(null)
  }

  function pick(f?: File) {
    if (!f) return
    setErr('')
    if (!EXTS.includes(extOf(f))) return setErr('Desteklenen biçimler: MP4, MOV ve MKV.')
    if (f.size > MAX_BYTES) return setErr('Tarayıcıda işlem için dosya en fazla 2 GB olabilir.')
    clearOut()
    if (src) URL.revokeObjectURL(src)
    setDur(0)
    setCur(0)
    setProg(0)
    setFile(f)
    setSrc(URL.createObjectURL(f))
    getFFmpeg().catch(() => {}) // motoru arka planda hazırla
  }

  const seek = (t: number) => {
    if (video.current) video.current.currentTime = t
    setCur(t)
  }

  function onMeta() {
    const d = video.current?.duration ?? 0
    if (!isFinite(d) || d <= 0) return setErr('Videonun süresi okunamadı.')
    setDur(d)
    setStart(0)
    setEnd(d)
  }

  function onTime() {
    const v = video.current!
    setCur(v.currentTime)
    if (!v.paused && v.currentTime >= endRef.current) {
      v.pause()
      v.currentTime = endRef.current
    }
  }

  function toggle() {
    const v = video.current!
    if (!v.paused) return v.pause()
    if (v.currentTime < start || v.currentTime >= end - 0.05) seek(start)
    v.play()
  }

  const range = (s: number, e: number, moved: 'start' | 'end') => {
    setStart(s)
    setEnd(e)
    seek(moved === 'start' ? s : e)
    clearOut()
  }

  async function run() {
    if (!file) return
    setBusy(true)
    setErr('')
    setProg(0)
    clearOut()
    try {
      const blob = await trimCopy(file, start, end, setProg)
      const base = file.name.replace(/\.[^.]+$/, '')
      setProg(1)
      setOut({ url: URL.createObjectURL(blob), name: `${base}_kirpildi.${extOf(file)}`, size: blob.size })
    } catch (e) {
      setErr('Kırpma başarısız oldu: ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    // Liquid glass: ışık yansıması imleci takip eder
    const mv = (e: PointerEvent) => {
      const g = (e.target as Element).closest?.('.glass') as HTMLElement | null
      if (!g) return
      const r = g.getBoundingClientRect()
      g.style.setProperty('--mx', `${e.clientX - r.left}px`)
      g.style.setProperty('--my', `${e.clientY - r.top}px`)
    }
    addEventListener('pointermove', mv)
    return () => removeEventListener('pointermove', mv)
  }, [])

  useEffect(() => {
    if (!thanks) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setThanks(false)
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [thanks])

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    pick(e.dataTransfer.files[0])
  }

  return (
    <>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <defs>
          <filter id="goo">
            <feGaussianBlur in="SourceGraphic" stdDeviation="16" result="b" />
            <feColorMatrix in="b" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10" />
          </filter>
          <filter id="lens" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.007 0.011" numOctaves="2" seed="7" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="46" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#8b3dff" />
            <stop offset="1" stopColor="#00b4ff" />
          </linearGradient>
        </defs>
      </svg>
      <div className="bg" aria-hidden="true">
        <div className="orbs"><i /><i /><i /><i /></div>
      </div>

      <header className="top">
        <div className="logo">
          <svg width="40" height="40" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="10" fill="url(#lg)" />
            <path d="M13 9h-3v14h3M19 9h3v14h-3" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </svg>
          KırpKanka
        </div>
        <div className="glass pill"><b className="dot" />Videon cihazından çıkmaz</div>
      </header>

      <main>
        <section className={'stage' + (file ? ' has-file' : '')}>
          <div className="hero">
            <h1>
              Videolarını
              <br />
              <span className="grad">Kaliteden Ödün<br />Vermeden Kırp.</span>
            </h1>
            <p>Hızlı, ücretsiz ve yeniden kodlama gerektirmeyen video kesme aracı.</p>
          </div>

          {!file && (
            <div
              className={'glass drop' + (over ? ' over' : '')}
              onDragOver={(e) => {
                e.preventDefault()
                setOver(true)
              }}
              onDragLeave={() => setOver(false)}
              onDrop={onDrop}
            >
              <div className="drop-icon" aria-hidden="true">
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
                </svg>
              </div>
              <h2>Videonu buraya bırak</h2>
              <p>MP4, MOV veya MKV. En fazla 2 GB.</p>
              <button className="btn primary" onClick={() => input.current?.click()}>
                Bilgisayardan video seç
              </button>
            </div>
          )}
        </section>
        <input ref={input} type="file" hidden accept=".mp4,.mov,.mkv,video/*" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />

        {err && <div className="alert" role="alert">{err}</div>}

        {file && (
          <section className="glass editor">
            <div className="file-row">
              <div>
                <strong>{file.name}</strong>
                <small>{fmtSize(file.size)}{dur > 0 && ` · ${fmt(dur)}`}</small>
              </div>
              <button className="btn ghost" disabled={busy} onClick={() => { setFile(null); setErr(''); clearOut() }}>
                Başka video seç
              </button>
            </div>

            <div className="ed-main">
              <video
                ref={video}
                src={src}
                className="player"
                controls={false}
                playsInline
                onLoadedMetadata={onMeta}
                onTimeUpdate={onTime}
                onClick={toggle}
                onError={() => setErr('Tarayıcın bu videoyu önizleyemiyor (codec veya kapsayıcı desteklenmiyor), bu yüzden kırpılamıyor.')}
              />
              {dur > 0 && <Timeline duration={dur} start={start} end={end} current={cur} onRange={range} onSeek={seek} />}
            </div>

            {dur > 0 && (
              <div className="ed-side">
                <div className="controls">
                  <button className="btn ghost" onClick={toggle}>Oynat / Durdur</button>
                  <button className="btn ghost" onClick={() => range(Math.min(cur, end - 0.1), end, 'start')}>Başlangıcı buraya al</button>
                  <button className="btn ghost" onClick={() => range(start, Math.max(cur, start + 0.1), 'end')}>Bitişi buraya al</button>
                </div>
                <div className="times">
                  <TimeField label="Başlangıç" value={start} onCommit={(n) => range(Math.max(0, Math.min(n, end - 0.1)), end, 'start')} />
                  <TimeField label="Bitiş" value={end} onCommit={(n) => range(start, Math.min(dur, Math.max(n, start + 0.1)), 'end')} />
                  <div className="field wide2"><span>Kırpılacak süre</span><output>{fmt(end - start)}</output></div>
                </div>

                <p className="note">
                  Yeniden kodlama yapılmaz (<code>-c copy</code>): FPS, çözünürlük, görüntü ve ses kalitesi birebir korunur.
                  Bu yöntemde kesim yalnızca anahtar karelerden yapılabildiği için çıktı, seçtiğin başlangıçtan biraz önce
                  başlayabilir ve bitiş tam seçtiğin kareye denk gelmeyebilir.
                </p>

                {busy ? (
                  <div className="progress" role="progressbar" aria-valuenow={Math.round(prog * 100)}>
                    <div className="bar" style={{ width: `${Math.max(6, prog * 100)}%` }} />
                    <span>Kırpılıyor… {Math.round(prog * 100)}%</span>
                  </div>
                ) : out ? (
                  <div className="done">
                    <span>Hazır · {fmtSize(out.size)}</span>
                    <a className="btn primary dl" href={out.url} download={out.name} onClick={() => setThanks(true)}>
                      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v12M7 11l5 5 5-5M5 20h14" /></svg>
                      Videoyu İndir
                    </a>
                    <button className="btn ghost" onClick={run}>Tekrar kırp</button>
                  </div>
                ) : (
                  <button className="btn primary wide" onClick={run}>Kırp</button>
                )}
              </div>
            )}
          </section>
        )}

        <section className="features">
          {[
            ['Yeniden kodlama yok', 'Akış olduğu gibi kopyalanır, bu yüzden işlem saniyeler sürer.'],
            ['Orijinal kalite', 'Codec, FPS, çözünürlük ve ses olduğu gibi kalır.'],
            ['Tarayıcında yerel işlem', 'Videon sunucuya yüklenmez, cihazından çıkmaz.'],
            ['Ücretsiz kullanım', 'Üyelik, filigran ve sınır yok.'],
          ].map(([t, d]) => (
            <div className="glass feat" key={t}>
              <h3>{t}</h3>
              <p>{d}</p>
            </div>
          ))}
        </section>
      </main>
      {thanks && (
        <div className="overlay" onClick={() => setThanks(false)}>
          <div className="glass modal" role="dialog" aria-modal="true" aria-labelledby="dl-title" onClick={(e) => e.stopPropagation()}>
            <div className="check" aria-hidden="true">
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            </div>
            <h2 id="dl-title">İndirme başlatıldı</h2>
            <p>Kırpılan video indirilenler klasörüne kaydediliyor.</p>
            <button className="btn primary wide" autoFocus onClick={() => setThanks(false)}>Eyw, Kanka!</button>
          </div>
        </div>
      )}
      <footer>KırpKanka, FFmpeg.wasm ile tarayıcında çalışır.</footer>
    </>
  )
}
