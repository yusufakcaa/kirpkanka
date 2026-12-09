export const fmt = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0
  const m = Math.floor(s / 60)
  const sec = s - m * 60
  return `${m}:${sec.toFixed(2).padStart(5, '0')}`
}

// "83.5", "1:23.5" veya "1:02:03.5" biçimlerini saniyeye çevirir.
export const parseTime = (t: string): number | null => {
  const parts = t.trim().replace(',', '.').split(':')
  if (parts.length > 3 || parts.some((p) => p === '' || isNaN(Number(p)))) return null
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0)
}

export const fmtSize = (b: number) =>
  b > 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GB` : `${(b / 1024 ** 2).toFixed(1)} MB`
