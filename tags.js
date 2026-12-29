// Read a bounded prefix even when a malformed tag claims the whole MP3.
const MAX_TAG = 12 * 1024 * 1024
const MAX_ART = 8 * 1024 * 1024

function number(bytes, offset, length, syncsafe = false) {
  if (offset + length > bytes.length) return -1
  let value = 0
  for (let i = offset; i < offset + length; i++) {
    if (syncsafe && bytes[i] > 127) return -1
    value = value * (syncsafe ? 128 : 256) + bytes[i]
  }
  return value
}

function unsync(bytes) {
  // ID3 can insert a zero after 0xff to avoid mimicking an MPEG frame.
  let out = 0
  for (let i = 0; i < bytes.length; i++) {
    bytes[out++] = bytes[i]
    if (bytes[i] === 255 && bytes[i + 1] === 0) i++
  }
  return bytes.subarray(0, out)
}

function legacyText(bytes) {
  // Some Japanese ID3v1 files use Shift_JIS without an encoding marker.
  if (bytes.some(b => b >= 128)) {
    for (const label of ['utf-8', 'shift_jis']) {
      try {
        const text = new TextDecoder(label, { fatal: true }).decode(bytes)
        if (label === 'utf-8' || /[\u3040-\u30ff\u3400-\u9fff]/.test(text)) return text
      } catch { /* try the next encoding */ }
    }
  }
  return new TextDecoder('windows-1252').decode(bytes)
}

function textValue(bytes, encoding = 0) {
  if (encoding > 3) return ''
  bytes = bytes.subarray(0, 4096)
  let value
  if (encoding === 0) {
    const end = bytes.indexOf(0)
    value = legacyText(end < 0 ? bytes : bytes.subarray(0, end))
  } else {
    const be = encoding === 2 || (bytes[0] === 254 && bytes[1] === 255)
    const charset = encoding === 3 ? 'utf-8' : be ? 'utf-16be' : 'utf-16le'
    value = new TextDecoder(charset).decode(bytes)
  }
  return value.split('\0', 1)[0].trim()
}

// Accept raster data only. Never fetch picture URLs embedded in tags.
function picture(bytes, old) {
  const encoding = bytes[0]
  if (encoding > 3) return
  const mimeEnd = old ? 3 : bytes.indexOf(0, 1)
  if (mimeEnd < 0 || mimeEnd > 256 || mimeEnd + 2 >= bytes.length) return
  const front = bytes[mimeEnd + 1] === 3
  const step = encoding === 1 || encoding === 2 ? 2 : 1
  let start = mimeEnd + 2
  while (start + step <= bytes.length) {
    start += step
    if (!bytes[start - 1] && !bytes[start - step]) break
  }
  const image = bytes.subarray(start)
  if (image.length < 12 || image.length > MAX_ART) return
  const magic = number(image, 0, 4)
  let type
  if (number(image, 0, 3) === 0xffd8ff) type = 'image/jpeg'
  else if (magic === 0x89504e47 && number(image, 4, 4) === 0x0d0a1a0a) type = 'image/png'
  else if (magic === 0x47494638) type = 'image/gif'
  else if (magic === 0x52494646 && number(image, 8, 4) === 0x57454250) type = 'image/webp'
  if (type) return { front, blob: new Blob([image], { type }) }
}

function parseFrames(data, version, flags, tags) {
  const old = version === 2
  const v4 = version === 4
  const headerSize = old ? 6 : 10
  if (!v4 && flags & 0x80) data = unsync(data)
  let offset = 0
  if (flags & 0x40) {
    if (old) return // Compressed ID3v2.2
    const extended = number(data, 0, 4, v4)
    if (extended < 1) return
    offset = extended + (v4 ? 0 : 4)
  }

  let front = false
  for (let i = 0; i < 1024 && offset + headerSize <= data.length; i++) {
    const id = String.fromCharCode(...data.subarray(offset, offset + (old ? 3 : 4)))
    if (!/^[A-Z0-9]+$/.test(id)) break
    const length = number(data, offset + (old ? 3 : 4), old ? 3 : 4, v4)
    const format = old ? 0 : data[offset + 9]
    offset += headerSize
    if (length < 0 || length > data.length - offset) break
    let body = data.subarray(offset, offset + length)
    offset += length
    if (!length || format & (v4 ? 0x0c : 0xc0)) continue // Encrypted or compressed
    if (v4 && (flags & 0x80 || format & 0x02)) body = unsync(body)
    if (format & (v4 ? 0x40 : 0x20)) body = body.subarray(1)
    if (v4 && format & 1) body = body.subarray(4)
    if (!body.length) continue
    if (id === 'TIT2' || id === 'TT2' || id === 'TPE1' || id === 'TP1') {
      const key = id === 'TIT2' || id === 'TT2' ? 'title' : 'artist'
      const value = textValue(body.subarray(1), body[0])
      if (value && !tags[key]) tags[key] = value
    } else if (!front && (id === 'APIC' || id === 'PIC')) {
      const result = picture(body, old)
      if (result && (result.front || !tags.art)) {
        tags.art = result.blob
        front = result.front
      }
    }
    if (tags.title && tags.artist && front) break
  }
}

export async function readTags(file) {
  const tags = {}
  try {
    const read = async (start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer())
    const header = await read(0, 10)
    const version = header[3]
    if (number(header, 0, 3) === 0x494433 && version >= 2 && version <= 4) {
      const size = Math.min(number(header, 6, 4, true), MAX_TAG)
      if (size > 0) parseFrames(await read(10, 10 + size), version, header[5], tags)
    }
    if (file.size >= 128 && (!tags.title || !tags.artist)) {
      const v1 = await read(-128)
      if (number(v1, 0, 3) === 0x544147) {
        const title = textValue(v1.subarray(3, 33))
        const artist = textValue(v1.subarray(33, 63))
        if (title && !tags.title) tags.title = title
        if (artist && !tags.artist) tags.artist = artist
      }
    }
  } catch { /* Metadata is optional. Let the user fill missing fields. */ }
  return tags
}
