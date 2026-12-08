import { readPreference, writePreference, finite } from '../persistence/preferences.js';
const IDS = new Set(['day', 'dusk', 'night', 'rain', 'snow']);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Original, deterministic ambience. No external requests, copyrighted recordings or autoplay.
export function createAmbience(id, sampleRate = 22050) {
  if (!IDS.has(id)) throw new Error('未知环境音');
  const seconds = 24,
    N = seconds * sampleRate,
    overlap = Math.floor(sampleRate * 0.65),
    length = N - overlap;
  let seed = { day: 315, dusk: 927, night: 417, rain: 1024, snow: 604 }[id];
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const channels = [];
  for (let channel = 0; channel < 2; channel++) {
    const raw = new Float32Array(N);
    let low = 0,
      soft = 0,
      previous = 0;
    for (let i = 0; i < N; i++) {
      const t = i / sampleRate,
        n = random() * 2 - 1;
      low += 0.014 * (n - low);
      soft += 0.16 * (n - soft);
      const gust =
        0.66 +
        0.18 * Math.sin((2 * Math.PI * t) / 12 + channel * 0.4) +
        0.12 * Math.sin((2 * Math.PI * t) / 8);
      let value = 0;
      if (id === 'day') value = low * 0.24 * gust + soft * 0.009;
      if (id === 'dusk')
        value =
          low * 0.34 * gust +
          0.005 * Math.sin(t * 2 * Math.PI * 79) * (0.5 + 0.5 * Math.sin((t * 2 * Math.PI) / 24));
      if (id === 'night') value = low * 0.14 * gust;
      if (id === 'rain') value = (soft * 0.36 + (n - previous) * 0.023) * gust + low * 0.15;
      if (id === 'snow') value = low * 0.2 * gust + soft * 0.009;
      raw[i] = value;
      previous = n;
    }
    const tone = (start, duration, freq, endFreq, amp, warble = 0) => {
      let phase = random() * Math.PI * 2;
      const a = Math.floor(start * sampleRate),
        count = Math.floor(duration * sampleRate);
      for (let i = 0; i < count && a + i < N; i++) {
        const u = i / count,
          f = freq + (endFreq - freq) * u + warble * Math.sin(u * Math.PI * 8);
        phase += (2 * Math.PI * f) / sampleRate;
        const envelope = Math.sin(Math.PI * u) ** 2;
        raw[a + i] += amp * envelope * (Math.sin(phase) + 0.16 * Math.sin(phase * 2));
      }
    };
    if (id === 'day')
      for (let k = 0; k < 14; k++) {
        const start = 0.8 + k * 1.65 + (channel ? 0.09 : 0),
          f = 1800 + (k % 4) * 370;
        tone(start, 0.17, f, f + 650, 0.043, 95);
        tone(start + 0.22, 0.13, f + 350, f + 110, 0.032, 80);
      }
    if (id === 'night')
      for (let k = 0; k < 14; k++)
        for (let j = 0; j < 3; j++)
          tone(1.1 + k * 1.5 + j * 0.12 + channel * 0.04, 0.065, 3500, 3590, 0.008, 70);
    if (id === 'rain')
      for (let k = 0; k < 56; k++)
        tone(
          0.4 + random() * 22,
          0.025 + random() * 0.035,
          700 + random() * 1600,
          300 + random() * 500,
          0.012 + random() * 0.018,
        );
    if (id === 'dusk')
      for (let k = 0; k < 3; k++) {
        const start = 2 + k * 7 + channel * 0.2;
        // Distant traffic wash, kept below the indoor listening level.
        for (let i = 0; i < 4 * sampleRate; i++) {
          const p = Math.floor(start * sampleRate) + i;
          if (p >= N) break;
          raw[p] +=
            0.007 *
            Math.sin((Math.PI * i) / (4 * sampleRate)) ** 2 *
            Math.sin((2 * Math.PI * (101 - (i / sampleRate) * 5) * i) / sampleRate);
        }
      }
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      if (i < overlap) {
        const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / (overlap - 1));
        out[i] = raw[length + i] * (1 - w) + raw[i] * w;
      } else out[i] = raw[i];
    }
    channels.push(out);
  }
  let peak = 0,
    square = 0;
  for (const v of channels[0]) {
    peak = Math.max(peak, Math.abs(v));
    square += v * v;
  }
  return {
    channels,
    sampleRate,
    length,
    stats: {
      id,
      duration: length / sampleRate,
      peak,
      rms: Math.sqrt(square / length),
      seamJump: Math.abs(channels[0][0] - channels[0][length - 1]),
    },
  };
}

export class AmbientAudio {
  constructor(onChange = () => {}) {
    this.onChange = onChange;
    this.enabled = false;
    this.muted = false;
    this.volume = 0.35;
    this.environment = 'dusk';
    this.context = null;
    this.master = null;
    this.analyser = null;
    this.voices = new Set();
    this.cache = new Map();
    this.active = null;
    this.ticket = 0;
    this.error = '';
    const pref = readPreference('little-room-ambient-v22');
    if (pref && typeof pref === 'object') {
      this.enabled = pref.enabled === true;
      this.muted = pref.muted === true;
      if (finite(pref.volume, 0, 1)) this.volume = pref.volume;
    }
    this.unlock = (event) => {
      if (
        event.isTrusted &&
        this.enabled &&
        !this.muted &&
        this.volume > 0 &&
        this.context?.state !== 'running'
      )
        this.setEnabled(true, { persist: false }).catch(() => {});
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('pointerdown', this.unlock, true);
      document.addEventListener('keydown', this.unlock, true);
    }
  }
  persist() {
    writePreference('little-room-ambient-v22', {
      enabled: this.enabled,
      muted: this.muted,
      volume: this.volume,
    });
  }
  notify() {
    this.onChange(this.getState());
  }
  async setEnabled(enabled, { persist = true } = {}) {
    this.enabled = !!enabled;
    this.error = '';
    if (persist) this.persist();
    if (enabled) {
      try {
        if (!this.context) {
          const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
          if (!Context) throw new Error('当前浏览器不支持环境音');
          this.context = new Context();
          this.master = this.context.createGain();
          this.master.gain.value = 0;
          this.analyser = this.context.createAnalyser();
          this.analyser.fftSize = 2048;
          this.master.connect(this.analyser);
          this.analyser.connect(this.context.destination);
          this.context.addEventListener('statechange', () => this.notify());
        }
        await this.context.resume();
        if (!this.enabled) return;
        this.setGain(0.35);
        await this.play(this.environment);
      } catch (e) {
        this.error = e.message;
        this.notify();
        throw e;
      }
    } else {
      this.ticket++;
      this.setGain(0.22);
      if (this.context) {
        const context = this.context;
        setTimeout(() => {
          if (!this.enabled && context.state === 'running') context.suspend();
        }, 400);
      }
    }
    this.notify();
  }
  setGain(duration = 0.18) {
    if (!this.master) return;
    const p = this.master.gain,
      t = this.context.currentTime;
    p.cancelAndHoldAtTime(t);
    p.linearRampToValueAtTime(this.enabled && !this.muted ? this.volume : 0, t + duration);
  }
  setVolume(value) {
    this.volume = clamp(Number(value) || 0, 0, 1);
    this.persist();
    this.setGain();
    this.notify();
  }
  setMuted(value) {
    this.muted = !!value;
    this.persist();
    this.setGain();
    this.notify();
  }
  async setEnvironment(id) {
    if (!IDS.has(id)) throw new Error('未知环境音');
    this.environment = id;
    if (this.enabled && this.context) await this.play(id);
    this.notify();
  }
  async play(id) {
    if (this.active?.id === id && !this.active.stopping) return;
    const ticket = ++this.ticket;
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (ticket !== this.ticket || !this.enabled) return;
    let record = this.cache.get(id);
    if (!record) {
      const generated = createAmbience(id),
        buffer = this.context.createBuffer(2, generated.length, generated.sampleRate);
      generated.channels.forEach((data, i) => buffer.copyToChannel(data, i));
      record = { buffer, stats: generated.stats };
      this.cache.set(id, record);
      while (this.cache.size > 2) this.cache.delete(this.cache.keys().next().value);
    }
    const source = this.context.createBufferSource(),
      gain = this.context.createGain(),
      time = this.context.currentTime;
    source.buffer = record.buffer;
    source.loop = true;
    gain.gain.value = 0;
    source.connect(gain);
    gain.connect(this.master);
    source.start();
    gain.gain.linearRampToValueAtTime(1, time + 1.2);
    const voice = { id, source, gain, stats: record.stats, stopping: false };
    this.voices.add(voice);
    source.onended = () => {
      this.voices.delete(voice);
      source.disconnect();
      gain.disconnect();
    };
    for (const old of this.voices)
      if (old !== voice && !old.stopping) {
        old.stopping = true;
        old.gain.gain.cancelAndHoldAtTime(time);
        old.gain.gain.linearRampToValueAtTime(0, time + 1.2);
        old.source.stop(time + 1.25);
      }
    this.active = voice;
    this.notify();
  }
  getState() {
    let outputRms = 0;
    if (this.analyser) {
      const values = new Float32Array(this.analyser.fftSize);
      this.analyser.getFloatTimeDomainData(values);
      outputRms = Math.sqrt(values.reduce((s, v) => s + v * v, 0) / values.length);
    }
    return {
      enabled: this.enabled,
      muted: this.muted,
      volume: this.volume,
      environment: this.environment,
      contextState: this.context?.state || 'not-created',
      playing: this.active?.id || null,
      liveVoices: this.voices.size,
      cacheSize: this.cache.size,
      masterGain: this.master?.gain.value || 0,
      outputRms,
      stats: this.active?.stats || null,
      error: this.error,
    };
  }
  dispose() {
    if (typeof document !== 'undefined') {
      document.removeEventListener('pointerdown', this.unlock, true);
      document.removeEventListener('keydown', this.unlock, true);
    }
    this.ticket++;
    for (const v of this.voices) {
      try {
        v.source.stop();
      } catch {}
    }
    this.voices.clear();
    this.cache.clear();
    this.context?.close();
  }
}
