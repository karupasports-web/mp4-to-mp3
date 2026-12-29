// Use a single media element for the entire queue, including lock-screen actions.
// One silent PCM sample lets the initial tap start that element synchronously
// while IndexedDB is reading the first MP3. No background timers are required.
const STARTER = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';

function shuffled(ids) {
  const result = [...ids];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export class Player {
  constructor({ audio, getAudio, getTrack, onChange = () => {}, onError = () => {} }) {
    Object.assign(this, { audio, getAudio, getTrack, onChange, onError });
    this.currentId = this.context = null;
    this.playing = this.shuffle = false;
    this.repeat = 'off';
    this.original = [];
    this.queue = [];
    this.request = 0;
    this.session = globalThis.navigator?.mediaSession;
    audio.preload = 'auto';
    audio.addEventListener('play', () => {
      if (this.src && !audio.paused && !this.playing) this._state(true);
    });
    audio.addEventListener('pause', () => {
      if (this.src && audio.paused && !audio.ended && this.playing) this._state(false);
    });
    audio.addEventListener('ended', () => {
      if (!this.src || !audio.ended) return;
      const next = this._successor();
      if (this.repeat === 'one') this._start(this.currentId);
      else if (next) this._start(next);
      else this._state(false);
    });
    audio.addEventListener('error', () => {
      if (this.src && audio.error) this._fail(audio.error);
    });
    for (const name of ['loadedmetadata', 'durationchange', 'ratechange', 'seeked', 'playing']) {
      audio.addEventListener(name, () => this._position());
    }
    const actions = {
      play: () => this._resume(),
      pause: () => this._pause(),
      nexttrack: () => this.next(),
      previoustrack: () => this.prev(),
      seekto: ({ seekTime }) => this.seek(seekTime),
      stop: () => this.stop()
    };
    for (const [name, fn] of Object.entries(actions)) {
      try { this.session?.setActionHandler(name, fn); } catch { /* Unsupported action. */ }
    }
  }

  play(ids, id, context = 'library') {
    const list = [...new Set(ids)].filter(key => this.getTrack(key));
    if (!list.length) return;
    this.context = context;
    this.original = list;
    this.queue = this.shuffle ? shuffled(list) : [...list];
    if (!list.includes(id)) id = this.queue[0];
    else if (this.shuffle) this.queue = [id, ...this.queue.filter(key => key !== id)];
    return this._start(id);
  }

  toggle() {
    return this.playing ? this._pause() : this._resume();
  }

  jumpTo(id) {
    if (this.queue.includes(id)) return this._start(id);
  }

  next() {
    if (!this.currentId) return;
    return this._start(this._successor() || this.queue[0]);
  }

  prev() {
    if (!this.currentId) return;
    if (this.src && this.audio.currentTime > 3) return this.seek(0);
    const i = this.queue.indexOf(this.currentId);
    return this._start(this.queue[i - 1] || this.queue[this.queue.length - 1]);
  }

  seek(seconds) {
    const { duration } = this.audio;
    if (!this.src || !Number.isFinite(seconds) || !Number.isFinite(duration)) return;
    this.audio.currentTime = Math.max(0, Math.min(seconds, duration));
    this._position();
  }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    this.queue = [...this.original];
    if (this.shuffle && this.currentId) {
      this.queue = [this.currentId, ...shuffled(this.queue.filter(id => id !== this.currentId))];
    }
    this._prepareNext();
    this.onChange();
  }

  cycleRepeat() {
    this.repeat = { off: 'all', all: 'one', one: 'off' }[this.repeat];
    this._prepareNext();
    this.onChange();
  }

  // Pass ids only when the *active* playlist's membership or order changed.
  reconcile(ids = this.original) {
    if (!this.currentId) return;
    const before = this.queue;
    this.original = [...new Set(ids)].filter(id => this.getTrack(id));
    const keep = new Set(this.original);
    if (!keep.size) return this.stop();
    const known = new Set(before);
    this.queue = this.shuffle
      ? before.filter(id => keep.has(id)).concat(shuffled(this.original.filter(id => !known.has(id))))
      : [...this.original];
    if (!keep.has(this.currentId)) {
      const next = before.slice(before.indexOf(this.currentId) + 1).find(id => keep.has(id));
      return this._start(next || this.queue[0], this.playing);
    }
    this._metadata();
    this._prepareNext();
    this.onChange();
  }

  stop() {
    ++this.request;
    this._release();
    this.currentId = this.context = this.upcoming = null;
    this.original = [];
    this.queue = [];
    this.audio.loop = false;
    this.audio.removeAttribute('src');
    this.audio.load();
    this._metadata();
    this._state(false);
  }

  _successor() {
    return this.queue[this.queue.indexOf(this.currentId) + 1] ||
      (this.repeat === 'all' ? this.queue[0] : null);
  }

  _prepareNext() {
    // A native loop keeps one-track repeat working even if JavaScript is suspended.
    this.audio.loop = this.repeat === 'one' || (this.repeat === 'all' && this.queue.length === 1);
    const id = this._successor();
    if (!id || id === this.currentId || this.audio.loop) {
      this.upcoming = null;
    } else if (this.upcoming?.id !== id) {
      // Read only one track ahead so an ended event need not await storage.
      const entry = this.upcoming = { id };
      this.getAudio(id).then(blob => { entry.blob = blob; }).catch(() => {});
    }
  }

  async _start(id, autoplay = true) {
    if (!this.getTrack(id)) return this.reconcile();
    this.failed = false;
    if (id === this.currentId && this.src && !this.audio.error) {
      this.audio.currentTime = 0;
      this._prepareNext();
      return autoplay ? this._play() : this._pause();
    }
    const request = ++this.request;
    const cached = this.upcoming?.id === id && this.upcoming.blob;
    this.upcoming = null;
    this._release();
    this.currentId = id;
    this.audio.loop = false;
    if (autoplay && !cached && !this.activated) {
      try {
        if (globalThis.navigator?.audioSession) navigator.audioSession.type = 'playback';
      } catch { /* Optional on iOS. */ }
      this.audio.src = STARTER;
      this.audio.play()?.catch(() => {});
    }
    this._metadata();
    this._state(autoplay);
    try {
      const file = cached || await this.getAudio(id);
      if (request !== this.request) return; // superseded while reading storage
      if (!file?.size) throw new Error('Missing MP3');
      const blob = file.type === 'audio/mpeg' ? file : file.slice(0, file.size, 'audio/mpeg');
      this.src = URL.createObjectURL(blob);
      this.audio.src = this.src;
      this._prepareNext();
      if (this.playing) return this._play();
    } catch (error) {
      if (request === this.request) this._fail(error);
    }
  }

  async _play() {
    const request = ++this.request;
    this.failed = false;
    try {
      const result = this.audio.play();
      this._state(true);
      await result;
      this.activated = true;
    } catch (error) {
      if (request === this.request && this.playing) this._fail(error);
    }
  }

  _resume() {
    if (!this.currentId) return;
    if (!this.src || this.audio.error) return this._start(this.currentId);
    if (this.audio.ended) return this._start(this.repeat === 'one' ? this.currentId : this.queue[0]);
    return this._play();
  }

  _pause() {
    this.audio.pause();
    this._state(false);
  }

  _release() {
    this.audio.pause();
    if (this.src) URL.revokeObjectURL(this.src);
    this.src = null;
    try { this.session?.setPositionState?.(); } catch { /* Optional. */ }
  }

  _fail(error) {
    // A decoder error can reject play() and also fire the media error event.
    if (this.failed) return;
    this.failed = true;
    ++this.request;
    this._state(false);
    if (error?.name === 'AbortError') return;
    this.onError(error?.name === 'NotAllowedError'
      ? '再生ボタンをもう一度タップしてください。'
      : '曲を再生できません。MP3ファイルを確認してください。');
  }

  _state(playing) {
    this.playing = playing;
    if (this.session) {
      try {
        this.session.playbackState = this.currentId ? (playing ? 'playing' : 'paused') : 'none';
      } catch { /* Optional. */ }
      this._position();
    }
    this.onChange();
  }

  _position() {
    const { duration, currentTime, playbackRate } = this.audio;
    if (!this.src || !this.session?.setPositionState || !Number.isFinite(duration) || duration <= 0) return;
    try {
      this.session.setPositionState({ duration, playbackRate, position: Math.min(currentTime, duration) });
    } catch { /* Some platforms manage position automatically. */ }
  }

  _metadata() {
    if (!this.session || !globalThis.MediaMetadata) return;
    if (this.artURL) URL.revokeObjectURL(this.artURL);
    this.artURL = null;
    const track = this.currentId && this.getTrack(this.currentId);
    try {
      if (track?.art) this.artURL = URL.createObjectURL(track.art);
      this.session.metadata = track ? new MediaMetadata({
        title: track.title,
        artist: track.artist || '',
        album: 'MUJK',
        artwork: this.artURL ? [{ src: this.artURL, type: track.art.type }] : []
      }) : null;
    } catch { /* Artwork and metadata support vary by browser. */ }
  }
}
