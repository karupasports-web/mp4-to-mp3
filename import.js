import { readTags } from './tags.js'

const MPEG1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const MPEG2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]

function frameLength(bytes, i) {
  const version = (bytes[i + 1] >> 3) & 3
  const bitrate = bytes[i + 2] >> 4
  const rate = (bytes[i + 2] >> 2) & 3
  if (i + 4 > bytes.length || bytes[i] !== 255 || (bytes[i + 1] & 0xe6) !== 0xe2 ||
      version === 1 || bitrate === 15 || rate === 3) return -1
  const hz = [44100, 48000, 32000][rate] / (version === 3 ? 1 : version === 2 ? 2 : 4)
  const kbps = (version === 3 ? MPEG1 : MPEG2)[bitrate]
  if (!kbps) return 0 // Free-format MP3
  return Math.floor((version === 3 ? 144000 : 72000) * kbps / hz) + ((bytes[i + 2] >> 1) & 1)
}

async function hasMP3Frames(file) {
  // An ID3 tag alone does not identify MP3. Skip tag artwork before scanning
  // for MPEG Layer III headers, even if the Files app supplied no MIME type.
  let offset = 0
  for (let i = 0; i < 8; i++) {
    const h = new Uint8Array(await file.slice(offset, offset + 10).arrayBuffer())
    if (h.length < 10 || h[0] !== 73 || h[1] !== 68 || h[2] !== 51) break
    if (h.subarray(6).some(n => n > 127)) break
    offset += 10 + h.subarray(6).reduce((n, b) => n * 128 + b, 0)
    if (h[3] === 4 && h[5] & 16) offset += 10
    if (offset >= file.size) return false
  }
  const bytes = new Uint8Array(await file.slice(offset, offset + 131072).arrayBuffer())
  let free = -1
  for (let i = 0; i + 4 <= bytes.length; i++) {
    if (bytes[i] !== 255) continue
    const size = frameLength(bytes, i)
    if (size < 0) continue
    if (size === 0) {
      if (free >= 0 && i - free > 24 && (bytes[free + 1] & 0xfe) === (bytes[i + 1] & 0xfe)) return true
      free = i
      continue
    }
    const next = i + size
    if (next + offset === file.size) return true
    if (frameLength(bytes, next) > 0 && (bytes[next + 1] & 0xfe) === (bytes[i + 1] & 0xfe) &&
        (bytes[next + 2] & 12) === (bytes[i + 2] & 12)) return true
  }
  return false
}

async function probeDuration(file) {
  const audio = new Audio()
  const url = URL.createObjectURL(file.slice(0, file.size, 'audio/mpeg'))
  let timer
  try {
    return await new Promise(resolve => {
      timer = setTimeout(() => resolve(0), 5000)
      audio.onloadedmetadata = () => resolve(Number.isFinite(audio.duration) ? audio.duration : 0)
      audio.onerror = () => resolve(0)
      audio.preload = 'metadata'
      audio.src = url
      audio.load()
    })
  } finally {
    clearTimeout(timer)
    audio.onloadedmetadata = audio.onerror = null
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(url)
  }
}

function rasterType(h) {
  const start = String.fromCharCode(...h)
  if (h[0] === 255 && h[1] === 216 && h[2] === 255) return 'image/jpeg'
  if (start.startsWith('\x89PNG')) return 'image/png'
  if (start.startsWith('GIF8')) return 'image/gif'
  if (start.startsWith('RIFF') && start.slice(8, 12) === 'WEBP') return 'image/webp'
  if (start.startsWith('II*\0') || start.startsWith('MM\0*')) return 'image/tiff'
  if (start.startsWith('BM')) return 'image/bmp'
  if (start.startsWith('\xff\x0a') || start.startsWith('\0\0\0\x0cJXL ')) return 'image/jxl'
  if (start.slice(4, 8) === 'ftyp') {
    const brand = start.slice(8, 12)
    if (/^avi[fs]$/.test(brand)) return 'image/avif'
    if (/^he[iv][cxms]$/.test(brand)) return 'image/heic'
    if (/^(mif1|msf1)$/.test(brand)) return 'image/heif'
  }
}

export async function thumbnail(blob) {
  const image = new Image()
  const canvas = document.createElement('canvas')
  let url, timer
  try {
    const type = rasterType(new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
    if (!type || /svg/i.test(blob.type)) throw new Error()
    url = URL.createObjectURL(blob.slice(0, blob.size, type))
    await new Promise((resolve, reject) => {
      timer = setTimeout(reject, 12000)
      image.onload = resolve
      image.onerror = reject
      image.src = url
    })
    const w = image.naturalWidth, h = image.naturalHeight
    const side = Math.min(w, h)
    if (!side) throw new Error()
    const size = Math.min(640, side)
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, size, size)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size)
    const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!jpeg?.size || jpeg.type !== 'image/jpeg') throw new Error()
    return jpeg
  } catch {
    throw new Error('画像を読み込めません。JPEGやPNGの画像を選んでください。')
  } finally {
    clearTimeout(timer)
    image.onload = image.onerror = null
    image.removeAttribute('src')
    if (url) URL.revokeObjectURL(url)
    canvas.width = canvas.height = 0
  }
}

export async function prepareFile(file) {
  let valid
  try {
    valid = await hasMP3Frames(file)
  } catch {
    throw new Error('曲を読み込めません。ファイルを端末にダウンロードして、もう一度お試しください。')
  }
  if (!valid) throw new Error('MP3形式の曲を選んでください。')
  const [tags, duration] = await Promise.all([readTags(file), probeDuration(file).catch(() => 0)])
  const art = tags.art ? await thumbnail(tags.art).catch(() => null) : null
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
  return {
    id,
    title: tags.title || file.name?.replace(/\.mp3$/i, '').trim() || '無題',
    artist: tags.artist || '',
    art,
    duration,
    addedAt: Date.now(),
    size: file.size
  }
}
