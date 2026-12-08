import { assets } from '../../shared/asset-urls.js';
import { publicUrl } from '../../shared/asset-urls.js';
import { readPreference, writePreference, finite } from '../persistence/preferences.js';
import { MusicLibrary } from '../persistence/music-library.js';
export class MusicPlayer {
  constructor(onChange = () => {}) {
    this.audio = document.querySelector('#music-audio');
    this.tracks = [];
    this.index = 0;
    this.urls = [];
    this.onChange = onChange;
    this.error = '';
    this.opened = false;
    this.playTicket = 0;
    this.volume = 0.45;
    try {
      const stored = Number(localStorage.getItem('little-room-music-volume') ?? 0.45);
      if (Number.isFinite(stored)) this.volume = Math.max(0, Math.min(1, stored));
    } catch {}
    this.preference = readPreference('little-room-music-v22', {});
    if (!this.preference || typeof this.preference !== 'object') this.preference = {};
    if (finite(this.preference.volume, 0, 1)) this.volume = this.preference.volume;
    this.library = new MusicLibrary();
    this.localBytes = 0;
    this.lastSave = 0;
    this.pendingSeek = null;
    this.audio.loop = this.preference.loop === true;
    document.querySelector('#music-loop').checked = this.audio.loop;
    this.audio.volume = this.volume;
    for (const event of [
      'play',
      'playing',
      'pause',
      'timeupdate',
      'loadedmetadata',
      'durationchange',
      'volumechange',
      'waiting',
      'canplay',
      'seeking',
      'seeked',
    ])
      this.audio.addEventListener(event, () => this.render());
    this.audio.addEventListener('loadedmetadata', () => {
      if (this.pendingSeek !== null && Number.isFinite(this.audio.duration)) {
        this.audio.currentTime = Math.min(
          this.pendingSeek,
          Math.max(0, this.audio.duration - 0.01),
        );
        this.pendingSeek = null;
      }
    });
    for (const event of ['pause', 'seeked'])
      this.audio.addEventListener(event, () => this.persist());
    this.audio.addEventListener('timeupdate', () => {
      if (performance.now() - this.lastSave > 1000) this.persist();
    });
    this.onLeave = () => this.persist();
    addEventListener('pagehide', this.onLeave);
    addEventListener('beforeunload', this.onLeave);
    this.onVisibility = () => {
      if (document.hidden) this.persist();
    };
    document.addEventListener('visibilitychange', this.onVisibility);
    this.audio.addEventListener('ended', () => this.next());
    this.audio.addEventListener('error', () => {
      this.error = '这首音频暂时无法播放，请选择其他 MP3。';
      this.render();
    });
    document
      .querySelector('#music-play')
      .addEventListener('click', () => (this.audio.paused ? this.play() : this.pause()));
    document.querySelector('#music-prev').addEventListener('click', () => this.next(-1));
    document.querySelector('#music-next').addEventListener('click', () => this.next(1));
    document.querySelector('#music-close').addEventListener('click', () => this.close());
    document.querySelector('#open-music').addEventListener('click', () => this.open());
    document.querySelector('#music-files').addEventListener('change', (e) => {
      this.addFiles([...e.target.files]);
      e.target.value = '';
    });
    document.querySelector('#music-tracks').addEventListener('change', (e) => {
      const wasPlaying = !this.audio.paused;
      this.select(Number(e.target.value));
      if (wasPlaying) this.play();
    });
    document.querySelector('#music-volume').addEventListener('input', (e) => {
      this.volume = Number(e.target.value) / 100;
      this.audio.volume = this.volume;
      try {
        localStorage.setItem('little-room-music-volume', this.volume);
      } catch {}
      this.render();
    });
    document.querySelector('#music-seek').addEventListener('input', (e) => {
      if (Number.isFinite(this.audio.duration))
        this.audio.currentTime = (Number(e.target.value) / 1000) * this.audio.duration;
    });
    document.querySelector('#music-loop').addEventListener('change', (e) => {
      this.audio.loop = e.target.checked;
      this.persist();
    });
    this.render();
  }
  async initialize() {
    try {
      const response = await fetch(assets.data.playlist);
      if (!response.ok) throw new Error('playlist');
      const data = await response.json();
      this.tracks = (data.tracks || [])
        .filter(
          (t) => typeof t.title === 'string' && typeof t.src === 'string' && t.src.endsWith('.mp3'),
        )
        .map((t) => ({ ...t, src: publicUrl(t.src) }));
    } catch {
      this.error = '默认曲目暂不可用，可以选择本地 MP3 试听。';
      this.render();
    }
    try {
      for (const record of (await this.library.open()).slice(0, 30)) {
        if (
          !(record.file instanceof Blob) ||
          !record.file.size ||
          record.file.size > 50 * 1024 * 1024 ||
          typeof record.fileKey !== 'string' ||
          typeof record.title !== 'string'
        )
          continue;
        if (this.localBytes + record.file.size > 200 * 1024 * 1024) break;
        this.localBytes += record.file.size;
        const url = URL.createObjectURL(record.file);
        this.urls.push(url);
        this.tracks.push({
          id: 'local:' + record.fileKey,
          title: record.title,
          artist: '本地文件 · 已保存在此浏览器',
          src: url,
          fileKey: record.fileKey,
        });
      }
    } catch {
      this.storageError = '音乐本地存储暂不可用；仍可选择 MP3 在本页播放。';
      this.error = this.storageError;
    }
    const pref = this.preference,
      index = this.tracks.findIndex((t) => t.id === pref.trackId);
    this.updateList();
    if (this.tracks.length)
      this.select(index >= 0 ? index : 0, {
        time: index >= 0 && finite(pref.time, 0, 86400) ? pref.time : 0,
      });
    this.render();
  }
  persist() {
    const track = this.tracks[this.index];
    if (!track) return;
    this.lastSave = performance.now();
    writePreference('little-room-music-v22', {
      trackId: track.id,
      time:
        this.pendingSeek ?? (Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0),
      volume: this.volume,
      loop: this.audio.loop,
    });
  }
  updateList() {
    const list = document.querySelector('#music-tracks');
    list.replaceChildren();
    this.tracks.forEach((t, i) => {
      const option = document.createElement('option');
      option.value = i;
      option.textContent = t.title;
      list.append(option);
    });
    list.value = String(this.index);
    this.render();
  }
  select(index, { time = 0 } = {}) {
    if (!this.tracks.length) return;
    this.playTicket++;
    this.audio.pause();
    this.index = (index + this.tracks.length) % this.tracks.length;
    this.pendingSeek = time;
    this.audio.src = this.tracks[this.index].src;
    this.audio.load();
    this.error = this.storageError || '';
    document.querySelector('#music-tracks').value = String(this.index);
    this.persist();
    this.render();
  }
  async play() {
    if (!this.tracks.length) {
      this.error = '请先选择一首 MP3。';
      this.render();
      return false;
    }
    const ticket = ++this.playTicket;
    try {
      this.error = '';
      await this.audio.play();
      if (ticket !== this.playTicket) return false;
      this.render();
      return true;
    } catch {
      if (ticket !== this.playTicket) return false;
      this.error = '点击播放按钮继续试听，或选择另一首 MP3。';
      this.render();
      return false;
    }
  }
  pause() {
    this.playTicket++;
    this.audio.pause();
    this.render();
  }
  async next(direction = 1) {
    if (!this.tracks.length) return;
    const playing = !this.audio.paused || this.audio.ended;
    this.select(this.index + direction);
    if (playing) await this.play();
  }
  addFiles(files) {
    let added = 0;
    for (const file of files.slice(0, 30)) {
      if (!/\.mp3$/i.test(file.name)) continue;
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (this.tracks.some((t) => t.fileKey === key)) continue;
      if (
        !file.size ||
        this.tracks.filter((t) => t.fileKey).length >= 30 ||
        file.size > 50 * 1024 * 1024 ||
        this.localBytes + file.size > 200 * 1024 * 1024
      ) {
        this.error = '请选择非空 MP3；曲库最多30首、合计200 MB，每首不超过50 MB。';
        continue;
      }
      const title = file.name.replace(/\.mp3$/i, ''),
        url = URL.createObjectURL(file),
        track = {
          id: 'local:' + key,
          title,
          artist: '本地文件 · 正在保存到此浏览器…',
          src: url,
          fileKey: key,
        };
      this.urls.push(url);
      this.localBytes += file.size;
      this.tracks.push(track);
      added++;
      this.library
        .save({ fileKey: key, title, file })
        .then(() => {
          track.artist = '本地文件 · 已保存在此浏览器';
          this.render();
        })
        .catch(() => {
          track.artist = '本地文件 · 仅本页可用';
          this.storageError = '这首 MP3 只在本页可用，本地保存失败；请检查浏览器存储空间。';
          this.error = this.storageError;
          this.render();
        });
    }
    if (!added && !this.error) this.error = '未添加新曲目，请选择 MP3 文件。';
    this.updateList();
    return added;
  }
  open() {
    this.opened = true;
    document.querySelector('#music-panel').hidden = false;
    this.render();
    document.querySelector('#music-play').focus({ preventScroll: true });
  }
  close() {
    const wasOpen = this.opened;
    this.opened = false;
    document.querySelector('#music-panel').hidden = true;
    this.render();
    if (wasOpen) document.querySelector('canvas')?.focus({ preventScroll: true });
  }
  render() {
    const state = this.getState(),
      format = (t) =>
        Number.isFinite(t)
          ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
          : '0:00';
    document.querySelector('#music-title').textContent = state.title || '选择一首音乐';
    document.querySelector('#music-artist').textContent =
      this.tracks[this.index]?.artist || '本地 MP3 播放列表';
    document.querySelector('#music-play').textContent = state.loading
      ? '准备中…'
      : state.playing
        ? '暂停'
        : '播放';
    document.querySelector('#music-play').setAttribute('aria-pressed', String(state.playing));
    document.querySelector('#music-time').textContent =
      `${format(state.time)} / ${format(state.duration)}`;
    document.querySelector('#music-seek').value =
      Number.isFinite(state.duration) && state.duration > 0
        ? (state.time / state.duration) * 1000
        : 0;
    document.querySelector('#music-seek').disabled = state.duration <= 0;
    document.querySelector('#music-volume').value = Math.round(this.volume * 100);
    document.querySelector('#music-volume-value').textContent = `${Math.round(this.volume * 100)}%`;
    document.querySelector('#music-error').textContent = this.error;
    document.querySelector('#music-panel').classList.toggle('is-playing', state.playing);
    for (const id of ['music-play', 'music-next', 'music-prev'])
      document.querySelector('#' + id).disabled = !this.tracks.length;
    this.onChange(state);
    if (this.tracks.length && this.lastVolume !== this.volume) {
      this.lastVolume = this.volume;
      this.persist();
    }
  }
  getState() {
    return {
      open: this.opened,
      playing: !this.audio.paused && !this.audio.ended && this.audio.readyState >= 2,
      loading: !this.audio.paused && this.audio.readyState < 2,
      readyState: this.audio.readyState,
      seeking: this.audio.seeking,
      title: this.tracks[this.index]?.title || null,
      index: this.index,
      tracks: this.tracks.map(({ title, id }) => ({ title, id })),
      time: this.audio.currentTime,
      duration: Number.isFinite(this.audio.duration) ? this.audio.duration : 0,
      volume: this.audio.volume,
      error: this.error,
    };
  }
  dispose() {
    this.persist();
    this.library.close();
    removeEventListener('pagehide', this.onLeave);
    removeEventListener('beforeunload', this.onLeave);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.playTicket++;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    for (const url of this.urls) URL.revokeObjectURL(url);
  }
}
