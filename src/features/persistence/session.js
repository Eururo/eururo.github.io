import { readPreference, writePreference, finite } from './preferences.js';
import { blocked } from '../navigation/collision.js';
export const SESSION_KEY = 'little-room-session-v22';
const MODES = ['walk', 'reading', 'supine'];
const VIEWS = [
  'overview',
  'reading',
  'sofa',
  'supine_top',
  'supine_side',
  'bed',
  'hips',
  'curve',
  'tailroot',
  'tailcontact',
  'character',
  'posters',
  'book',
  'recordplayer',
  'window',
  'face',
];
const vector = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => finite(x, -200, 200));
export class RoomSession {
  constructor(capture, isReady) {
    Object.assign(this, { capture, isReady });
    this.last = '';
    this.nextAt = 0;
    this.saved = readPreference(SESSION_KEY);
    this.onLeave = () => this.save(true);
    addEventListener('pagehide', this.onLeave);
    addEventListener('beforeunload', this.onLeave);
    this.onVisibility = () => {
      if (document.hidden) this.save(true);
    };
    document.addEventListener('visibilitychange', this.onVisibility);
  }
  save(force = false) {
    if (!this.isReady()) return false;
    const now = performance.now();
    if (!force && now < this.nextAt) return false;
    this.nextAt = now + 1000;
    const value = { version: 1, ...this.capture() },
      text = JSON.stringify(value);
    if (text === this.last) return true;
    if (writePreference(SESSION_KEY, value)) {
      this.last = text;
      return true;
    }
    return false;
  }
  async restore({
    meta,
    motor,
    walkerRoot,
    camera,
    controls,
    setMode,
    setView,
    ensurePoses,
    query,
  }) {
    const s = this.saved;
    if (!s || s.version !== 1) return false;
    const actor = s.actor;
    if (
      actor &&
      finite(actor.x, 0, meta.width) &&
      finite(actor.z, -meta.depth, 0) &&
      finite(actor.yaw, -Math.PI * 100, Math.PI * 100) &&
      !blocked(actor.x, actor.z, actor.yaw, meta)
    ) {
      Object.assign(motor, { x: actor.x, z: actor.z, yaw: actor.yaw, moving: false });
      walkerRoot.position.set(actor.x, 0, actor.z);
      walkerRoot.rotation.y = actor.yaw;
    }
    if (!MODES.includes(query.get('pose')) && MODES.includes(s.mode) && s.mode !== 'walk') {
      try {
        await ensurePoses();
        await setMode(s.mode, { autonomous: true });
      } catch {
        /* A failed pose load falls back to the usable standing room. */
      }
    }
    if (
      !VIEWS.includes(query.get('view')) &&
      s.camera &&
      vector(s.camera.position) &&
      vector(s.camera.target)
    ) {
      const c = s.camera,
        d = Math.hypot(...c.position.map((v, i) => v - c.target[i]));
      if (d >= controls.minDistance && d <= controls.maxDistance) {
        setView(VIEWS.includes(c.view) ? c.view : 'overview');
        camera.position.fromArray(c.position);
        controls.target.fromArray(c.target);
        if (finite(c.fov, 25, 60)) camera.fov = c.fov;
        camera.updateProjectionMatrix();
        const damping = controls.enableDamping;
        controls.enableDamping = false;
        controls.update();
        controls.enableDamping = damping;
      }
    }
    return true;
  }
}
