import { blocked } from '../navigation/collision.js';

export const AUTONOMY_IDLE_SECONDS = 20;
const PREF_KEY = 'little-room-autonomous-life-v13';
const labels = {
  walking: '自己散步中',
  approachingReading: '准备去读书',
  approachingSleep: '准备去休息',
  resting: '停下来看看',
  settling: '停下来看看',
  retry: '停下来看看',
  reading: '自己读书中',
  sleeping: '正在小睡',
};

export class AutonomousLife {
  constructor(
    game,
    {
      random = Math.random,
      storage,
      idleDelay = AUTONOMY_IDLE_SECONDS,
      isVisible = () => true,
      blockedByUI = () => null,
    } = {},
  ) {
    Object.assign(this, { game, random, idleDelay, isVisible, blockedByUI });
    this.ready = false;
    this.enabled = true;
    this.active = false;
    this.phase = 'waiting';
    this.activity = null;
    this.quietSeconds = 0;
    this.remaining = 0;
    this.activeClock = 0;
    this.energy = 0.82;
    this.completed = 0;
    this.lastActivity = null;
    this.lastRead = -120;
    this.lastSleep = 0;
    this.failures = 0;
    this.epoch = 0;
    this.pausedReason = null;
    this.history = [];
    try {
      this.storage = storage ?? globalThis.localStorage;
      const pref = JSON.parse(this.storage?.getItem(PREF_KEY) || 'null');
      if (pref?.enabled === false) this.enabled = false;
    } catch {}
  }
  setReady() {
    this.ready = true;
    this.quietSeconds = 0;
  }
  duration(min, max) {
    return min + (max - min) * this.random();
  }
  remember(event) {
    this.history.push({ event, at: Math.round(this.activeClock * 10) / 10 });
    if (this.history.length > 24) this.history.shift();
  }
  setEnabled(value) {
    this.userIntent('setting');
    this.enabled = !!value;
    try {
      this.storage?.setItem(PREF_KEY, JSON.stringify({ enabled: this.enabled }));
    } catch {}
  }
  stopOwnedRoute() {
    this.game.navigator.cancel();
    this.game.travelKind = null;
    this.game.marker.visible = false;
    this.game.clearInput();
  }
  userIntent(reason = 'user') {
    this.epoch++;
    if (this.active) {
      this.stopOwnedRoute();
      this.remember('user-takeover');
    }
    this.active = false;
    this.phase = 'waiting';
    this.activity = null;
    this.remaining = 0;
    this.quietSeconds = 0;
    this.pausedReason = reason;
  }
  enter(phase, activity, remaining = 0) {
    this.active = true;
    this.phase = phase;
    this.activity = activity;
    this.remaining = remaining;
    this.pausedReason = null;
    this.remember(phase);
  }
  beginHold(mode) {
    if (mode === 'reading') this.enter('reading', 'reading', this.duration(70, 110));
    else this.enter('sleeping', 'sleep', this.duration(110, 160));
  }
  beginWander() {
    if (this.game.getMode() !== 'walk') this.game.setMode('walk', { autonomous: true });
    const { motor, meta } = this.game,
      candidates = [];
    for (const fx of [0.28, 0.42, 0.56, 0.7, 0.82])
      for (const fz of [0.18, 0.32, 0.47, 0.62]) {
        const x = meta.width * fx,
          z = -meta.depth * fz,
          distance = Math.hypot(x - motor.x, z - motor.z),
          yaw = Math.atan2(x - motor.x, z - motor.z);
        if (distance >= 2 && distance <= 7.5 && !blocked(x, z, yaw, meta))
          candidates.push({ x, z });
      }
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    this.enter('walking', 'wander');
    const epoch = this.epoch;
    for (const target of candidates.slice(0, 6))
      if (
        this.game.go(
          target,
          () => {
            if (this.active && epoch === this.epoch) {
              this.failures = 0;
              this.enter('resting', 'wander', this.duration(8, 16));
            }
          },
          { autonomous: true },
        )
      )
        return true;
    this.routeError();
    return false;
  }
  beginFurniture(kind) {
    this.enter(
      kind === 'reading' ? 'approachingReading' : 'approachingSleep',
      kind === 'reading' ? 'reading' : 'sleep',
    );
    if (!this.game.interact(kind, { autonomous: true })) {
      this.routeError();
      return false;
    }
    return true;
  }
  chooseNext() {
    const mode = this.game.getMode();
    if (mode === 'reading' || mode === 'supine') {
      this.beginHold(mode);
      return;
    }
    if (this.completed === 0) {
      this.beginWander();
      return;
    }
    if (
      (this.energy < 0.45 || this.activeClock - this.lastSleep > 300) &&
      this.lastActivity !== 'sleep'
    ) {
      this.beginFurniture('supine');
      return;
    }
    if (this.activeClock - this.lastRead > 70 && this.lastActivity !== 'reading') {
      this.beginFurniture('reading');
      return;
    }
    this.beginWander();
  }
  routeError() {
    if (!this.active) return;
    this.stopOwnedRoute();
    this.failures++;
    if (this.failures >= 3) {
      this.active = false;
      this.phase = 'waiting';
      this.activity = null;
      this.quietSeconds = 0;
      this.remember('route-cooldown');
      this.failures = 0;
    } else this.enter('retry', null, this.duration(8, 14));
  }
  completeHold() {
    if (this.completingHold) return;
    this.completingHold = true;
    const epoch = this.epoch,
      activity = this.activity;
    const finish = (ok) => {
      this.completingHold = false;
      if (ok === false || !this.active || epoch !== this.epoch) return;
      this.lastActivity = activity;
      this.completed++;
      if (activity === 'reading') this.lastRead = this.activeClock;
      else if (activity === 'sleep') {
        this.lastSleep = this.activeClock;
        this.energy = 1;
      }
      this.enter('settling', null, this.duration(4, 8));
    };
    const leave = this.game.setMode('walk', { autonomous: true });
    if (leave?.then)
      leave.then(finish, () => {
        this.completingHold = false;
        this.userIntent('wake-failed');
      });
    else finish(leave);
  }
  update(elapsed) {
    if (!this.ready) return;
    const dt = Math.max(0, Math.min(Number.isFinite(elapsed) ? elapsed : 0, 0.5));
    if (!this.enabled) {
      this.pausedReason = 'disabled';
      return;
    }
    const reason = !this.isVisible()
      ? 'hidden'
      : this.blockedByUI() || (this.game.keys.size ? 'keyboard' : null);
    if (reason) {
      if (this.active) this.userIntent(reason);
      this.quietSeconds = 0;
      this.pausedReason = reason;
      return;
    }
    if (this.game.wakePending) return;
    if (!this.active) {
      if (
        this.game.navigator.active ||
        (this.game.getMode() === 'walk' && this.game.motor.moving)
      ) {
        this.quietSeconds = 0;
        this.pausedReason = 'manual-movement';
        return;
      }
      this.pausedReason = null;
      this.quietSeconds += dt;
      if (this.quietSeconds < this.idleDelay) return;
      this.chooseNext();
      return;
    }
    this.activeClock += dt;
    const change =
      this.phase === 'sleeping'
        ? dt / 100
        : this.phase === 'reading'
          ? -dt / 700
          : this.phase === 'walking' || this.phase.startsWith('approaching')
            ? -dt / 350
            : dt / 1500;
    this.energy = Math.max(0, Math.min(1, this.energy + change));
    if (this.phase === 'approachingReading' || this.phase === 'approachingSleep') {
      const mode = this.phase === 'approachingReading' ? 'reading' : 'supine';
      if (this.game.getMode() === mode) {
        this.failures = 0;
        this.beginHold(mode);
      } else if (!this.game.navigator.active && !this.game.posePending) this.routeError();
      return;
    }
    if (this.phase === 'walking') {
      if (!this.game.navigator.active) this.routeError();
      return;
    }
    this.remaining = Math.max(0, this.remaining - dt);
    if (this.remaining > 0) return;
    if (this.phase === 'reading' || this.phase === 'sleeping') {
      this.completeHold();
      return;
    }
    if (this.phase === 'resting') {
      this.lastActivity = 'wander';
      this.completed++;
      this.chooseNext();
      return;
    }
    if (this.phase === 'settling' || this.phase === 'retry') this.beginWander();
  }
  getState() {
    return {
      ready: this.ready,
      enabled: this.enabled,
      active: this.active,
      phase: this.phase,
      activity: this.activity,
      label: this.active ? (this.game.wakePending ? '慢慢醒来' : labels[this.phase] || '') : '',
      quietSeconds: this.quietSeconds,
      idleDelay: this.idleDelay,
      remaining: this.remaining,
      energy: this.energy,
      completed: this.completed,
      pausedReason: this.pausedReason,
      history: this.history.map((v) => ({ ...v })),
    };
  }
  dispose() {
    if (this.active) this.stopOwnedRoute();
    this.active = false;
    this.ready = false;
  }
}
