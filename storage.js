// Keep the audio out of library reads, and commit related changes together.
let connection

export function openDB() {
  if (connection) return connection
  const pending = new Promise((resolve, reject) => {
    const request = indexedDB.open('MUJK', 1)
    let blocked = false
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('tracks', { keyPath: 'id' })
      db.createObjectStore('audio')
      db.createObjectStore('playlists', { keyPath: 'id' })
    }
    request.onblocked = () => {
      blocked = true
      reject(new Error('ほかのMUJKの画面を閉じて、もう一度お試しください。'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      if (blocked) return db.close()
      db.onclose = db.onversionchange = () => {
        if (connection === pending) connection = null
        db.close()
      }
      resolve(db)
    }
  })
  connection = pending
  pending.catch(() => {
    if (connection === pending) connection = null
  })
  return pending
}

// Issue requests synchronously or from IDB events. Safari can commit an idle
// transaction before an unrelated promise resolves.
async function run(stores, mode, operation) {
  const db = await openDB()
  const tx = db.transaction(stores, mode)
  return new Promise((resolve, reject) => {
    let request, failure
    tx.oncomplete = () => resolve(request?.result)
    // Later requests may report AbortError. Preserve the original cause.
    tx.onerror = event => { failure ||= event.target.error }
    tx.onabort = () => reject(failure || tx.error || new DOMException('保存を中断しました。', 'AbortError'))
    try {
      request = operation(...stores.map(name => tx.objectStore(name)))
    } catch (error) {
      failure = error
      tx.abort()
    }
  })
}

// Some WebKit configurations reject Blob/File values in IndexedDB. Copy the
// bytes before opening a write transaction so imports also survive file moves.
async function encodeTrack(track) {
  const { art, ...details } = track
  return { ...details, art: art ? { data: await art.arrayBuffer(), type: art.type } : null }
}

export async function listTracks() {
  const tracks = await run(['tracks'], 'readonly', store => store.getAll())
  for (const track of tracks) {
    if (track.art) track.art = new Blob([track.art.data], { type: track.art.type })
  }
  return tracks.sort((a, b) => b.addedAt - a.addedAt)
}

export async function getAudio(id) {
  const data = await run(['audio'], 'readonly', store => store.get(id))
  if (data) return new Blob([data], { type: 'audio/mpeg' })
}

export async function addTrack(track, audioBlob) {
  if (!(audioBlob instanceof Blob) || !audioBlob.size) throw new TypeError('MP3が空です。')
  const [record, audio] = await Promise.all([encodeTrack(track), audioBlob.arrayBuffer()])
  await run(['tracks', 'audio'], 'readwrite', (tracks, files) => {
    tracks.add(record)
    files.add(audio, record.id)
  })
}

export async function updateTrack(track) {
  const record = await encodeTrack(track)
  return run(['tracks'], 'readwrite', tracks => {
    const request = tracks.getKey(record.id)
    request.onsuccess = () => {
      // A second window may already have deleted the track and audio.
      if (request.result === undefined) return tracks.transaction.abort()
      tracks.put(record)
    }
  })
}

export function deleteTrack(id) {
  return run(['tracks', 'audio', 'playlists'], 'readwrite', (tracks, files, lists) => {
    tracks.delete(id)
    files.delete(id)
    const request = lists.getAll()
    request.onsuccess = () => {
      for (const list of request.result) {
        if (list.trackIds.includes(id)) {
          list.trackIds = list.trackIds.filter(trackId => trackId !== id)
          lists.put(list)
        }
      }
    }
  })
}

export async function listPlaylists() {
  const lists = await run(['playlists'], 'readonly', store => store.getAll())
  return lists.sort((a, b) => b.createdAt - a.createdAt)
}

export function putPlaylist(playlist) {
  return run(['playlists', 'tracks'], 'readwrite', (lists, tracks) => {
    const request = tracks.getAllKeys()
    request.onsuccess = () => {
      const valid = new Set(request.result)
      const trackIds = [...new Set(playlist.trackIds)].filter(id => valid.has(id))
      lists.put({ ...playlist, trackIds })
    }
  })
}

export async function deletePlaylist(id) {
  await run(['playlists'], 'readwrite', store => store.delete(id))
}
