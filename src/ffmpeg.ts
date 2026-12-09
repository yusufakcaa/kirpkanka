import { FFmpeg } from '@ffmpeg/ffmpeg'
import coreURL from '@ffmpeg/core?url'
import wasmURL from '@ffmpeg/core/wasm?url'

// FFmpeg.wasm kendi Web Worker'ında çalışır; ana arayüz işlem sırasında donmaz.
// Çekirdek dosyalar pakete dahil edilir (CDN yok, video hiçbir yere yüklenmez).
let instance: FFmpeg | null = null
let loading: Promise<FFmpeg> | null = null

export function getFFmpeg(): Promise<FFmpeg> {
  if (instance) return Promise.resolve(instance)
  loading ??= (async () => {
    const f = new FFmpeg()
    await f.load({ coreURL, wasmURL })
    instance = f
    return f
  })().catch((e) => {
    loading = null
    throw e
  })
  return loading
}

export const extOf = (file: File) => (file.name.split('.').pop() || 'mp4').toLowerCase()

/**
 * Yeniden kodlamadan (-c copy) kırpar. Giriş dosyası belleğe kopyalanmadan
 * WORKERFS ile bağlanır; çıktı bellekte üretilir.
 */
export async function trimCopy(
  file: File,
  start: number,
  end: number,
  onProgress: (p: number) => void,
): Promise<Blob> {
  const ext = extOf(file)
  const inName = `input.${ext}`
  const outName = `output.${ext}`
  const ff = await getFFmpeg()
  const onProg = ({ progress }: { progress: number }) =>
    onProgress(Math.min(1, Math.max(0, progress)))
  ff.on('progress', onProg)
  try {
    await ff.createDir('/in').catch(() => {})
    await ff.mount('WORKERFS' as never, { files: [new File([file], inName)] }, '/in')
    const code = await ff.exec([
      '-ss', start.toFixed(3),
      '-i', `/in/${inName}`,
      '-t', (end - start).toFixed(3),
      '-map', '0:v', '-map', '0:a?',
      '-c', 'copy',
      '-avoid_negative_ts', 'make_zero',
      outName,
    ])
    if (code !== 0) throw new Error('FFmpeg işlemi hata kodu döndürdü: ' + code)
    const data = (await ff.readFile(outName)) as Uint8Array
    if (!data.length) throw new Error('Boş çıktı üretildi.')
    return new Blob([data as BlobPart], { type: file.type || `video/${ext}` })
  } finally {
    ff.off('progress', onProg)
    await ff.deleteFile(outName).catch(() => {})
    await ff.unmount('/in').catch(() => {})
    await ff.deleteDir('/in').catch(() => {})
  }
}
