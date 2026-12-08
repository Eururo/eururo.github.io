const PREF_KEY = 'little-room-expression-preference-v14';
const IDS = new Set(['default', 'happy', 'wink', 'sleepy', 'surprised']);

export class LivingExpressions {
  constructor({ apply, read, preload = () => Promise.resolve(), random = Math.random, storage }) {
    Object.assign(this, { apply, read, preload, random });
    this.manualId = 'default';
    this.manualLocked = false;
    this.sleeping = false;
    this.waking = false;
    this.wakeDefault = false;
    this.manualSleepOverride = false;
    this.transient = null;
    this.nextIn = this.duration(5, 10);
    this.lastAuto = null;
    this.pending = false;
    this.pendingSource = null;
    this.ticket = 0;
    this.intent = 0;
    this.disposed = false;
    this.error = '';
    this.history = [];
    this.warmed = false;
    try {
      this.storage = storage ?? globalThis.localStorage;
      const pref = JSON.parse(this.storage?.getItem(PREF_KEY) || 'null');
      if (pref?.locked && IDS.has(pref.id)) {
        this.manualId = pref.id;
        this.manualLocked = true;
      }
    } catch {}
  }
  duration(min, max) {
    return min + (max - min) * this.random();
  }
  preferred() {
    return this.wakeDefault ? 'default' : this.manualLocked ? this.manualId : 'default';
  }
  persist() {
    try {
      if (this.manualLocked)
        this.storage?.setItem(PREF_KEY, JSON.stringify({ id: this.manualId, locked: true }));
      else this.storage?.removeItem(PREF_KEY);
    } catch {}
  }
  remember(source, id) {
    this.history.push({ source, id });
    if (this.history.length > 24) this.history.shift();
  }
  async request(id, source) {
    const ticket = ++this.ticket;
    this.pending = true;
    this.pendingSource = source;
    this.error = '';
    try {
      const result = await this.apply(id);
      if (this.disposed || ticket !== this.ticket) return false;
      if (result !== false) this.remember(source, id);
      return result !== false;
    } catch (e) {
      if (ticket === this.ticket) this.error = e.message || '表情暂时无法切换';
      throw e;
    } finally {
      if (ticket === this.ticket) {
        this.pending = false;
        this.pendingSource = null;
      }
    }
  }
  initialize() {
    return this.manualLocked
      ? this.request(this.manualId, 'manual-restore')
      : Promise.resolve(true);
  }
  selectManual(id) {
    if (!IDS.has(id)) return Promise.reject(new Error('未知表情'));
    const before = { id: this.manualId, locked: this.manualLocked },
      intent = ++this.intent;
    this.waking = false;
    this.wakeDefault = false;
    this.manualId = id;
    this.manualLocked = true;
    this.manualSleepOverride = this.sleeping;
    this.transient = null;
    this.nextIn = this.duration(12, 24);
    this.persist();
    return this.request(id, 'manual').catch((e) => {
      if (this.intent === intent) {
        this.manualId = before.id;
        this.manualLocked = before.locked;
        this.persist();
        this.request(this.sleeping ? 'sleepy' : this.preferred(), 'recover').catch(() => {});
      }
      throw e;
    });
  }
  resumeAutomatic() {
    this.intent++;
    this.waking = false;
    this.wakeDefault = false;
    this.manualLocked = false;
    this.manualId = 'default';
    this.manualSleepOverride = false;
    this.transient = null;
    this.nextIn = this.duration(5, 10);
    this.persist();
    return this.request(this.sleeping ? 'sleepy' : 'default', 'resume');
  }
  enterSleep() {
    this.intent++;
    this.waking = false;
    this.wakeDefault = false;
    this.sleeping = true;
    this.manualSleepOverride = false;
    this.transient = null;
    this.nextIn = this.duration(5, 10);
    return this.request('sleepy', 'sleep');
  }
  beginWake() {
    this.intent++;
    this.waking = true;
    this.manualSleepOverride = false;
    this.transient = null;
    return this.request('default', 'wake-start');
  }
  leaveSleep() {
    const prepared = this.waking;
    this.intent++;
    this.sleeping = false;
    this.waking = false;
    this.wakeDefault = true;
    this.manualSleepOverride = false;
    this.transient = null;
    this.nextIn = this.duration(5, 10);
    return prepared && this.read().current === 'default'
      ? Promise.resolve(true)
      : this.request('default', 'wake');
  }
  restoreTransient() {
    this.intent++;
    this.transient = null;
    this.nextIn = this.duration(12, 24);
    this.request(this.preferred(), 'restore').catch(() => {});
  }
  startAutomatic() {
    if (this.disposed || this.manualLocked || this.sleeping || this.pending) return false;
    let id = this.random() < 0.65 ? 'wink' : 'happy';
    if (id === this.lastAuto && this.random() < 0.5) id = id === 'wink' ? 'happy' : 'wink';
    const intent = this.intent;
    this.request(id, 'auto')
      .then((ok) => {
        if (
          ok &&
          !this.disposed &&
          intent === this.intent &&
          !this.manualLocked &&
          !this.sleeping
        ) {
          this.lastAuto = id;
          this.transient = {
            id,
            remaining: id === 'wink' ? this.duration(0.35, 0.6) : this.duration(2.5, 4.5),
          };
        }
      })
      .catch(() => {
        this.nextIn = this.duration(15, 25);
      });
    return true;
  }
  update(
    elapsed,
    { autonomous = false, phase = 'waiting', mode = 'walk', preparingSleep = false } = {},
  ) {
    if (this.disposed || this.waking) return;
    const dt = Math.max(0, Math.min(Number.isFinite(elapsed) ? elapsed : 0, 0.5));
    if (preparingSleep && !this.sleeping) this.preload(['sleepy']).catch(() => {});
    if (this.sleeping || mode === 'supine') {
      if (autonomous && phase === 'sleeping' && this.manualSleepOverride) {
        this.manualSleepOverride = false;
        this.intent++;
        this.transient = null;
        this.request('sleepy', 'sleep-resume').catch(() => {});
      }
      return;
    }
    const eligible =
      autonomous &&
      ['walking', 'resting', 'settling', 'approachingReading', 'reading'].includes(phase);
    if (!eligible || this.manualLocked) {
      if (this.transient || this.pendingSource === 'auto') this.restoreTransient();
      return;
    }
    if (!this.warmed) {
      this.warmed = true;
      this.preload(['happy', 'wink']).catch(() => {});
    }
    if (this.transient) {
      this.transient.remaining -= dt;
      if (this.transient.remaining <= 0) this.restoreTransient();
      return;
    }
    if (this.pending || this.read().transition < 1) return;
    this.nextIn -= dt;
    if (this.nextIn <= 0) this.startAutomatic();
  }
  getState() {
    return {
      manualLocked: this.manualLocked,
      manualId: this.manualId,
      preferred: this.preferred(),
      sleeping: this.sleeping,
      waking: !!this.waking,
      wakeDefault: !!this.wakeDefault,
      manualSleepOverride: this.manualSleepOverride,
      transient: this.transient ? { ...this.transient } : null,
      nextIn: this.nextIn,
      pending: this.pending,
      pendingSource: this.pendingSource,
      error: this.error,
      history: this.history.map((v) => ({ ...v })),
    };
  }
  dispose() {
    this.disposed = true;
    this.intent++;
    this.ticket++;
    this.transient = null;
  }
}
