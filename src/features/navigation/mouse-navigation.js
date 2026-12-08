import { blocked, resolveStep } from './collision.js';
import { wrapAngle } from '../character/movement.js';

const DIRS = [
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, -1],
  [-1, 0],
  [-1, 1],
];
const angle = (i) => Math.atan2(DIRS[i][0], DIRS[i][1]);
class Heap {
  constructor() {
    this.a = [];
  }
  push(v) {
    const a = this.a;
    let i = a.length;
    a.push(v);
    while (i) {
      const p = (i - 1) >> 1;
      if (a[p].f <= v.f) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = v;
  }
  pop() {
    const a = this.a,
      first = a[0],
      last = a.pop();
    if (a.length) {
      let i = 0;
      while (true) {
        let k = i * 2 + 1;
        if (k >= a.length) break;
        if (k + 1 < a.length && a[k + 1].f < a[k].f) k++;
        if (a[k].f >= last.f) break;
        a[i] = a[k];
        i = k;
      }
      a[i] = last;
    }
    return first;
  }
  get size() {
    return this.a.length;
  }
}
function edgeClear(a, b, fromYaw, toYaw, meta) {
  for (let i = 1; i <= 4; i++) {
    const t = i / 4;
    if (
      blocked(
        a.x + (b.x - a.x) * t,
        a.z + (b.z - a.z) * t,
        fromYaw + wrapAngle(toYaw - fromYaw) * t,
        meta,
      )
    )
      return false;
  }
  return true;
}
export function findPath(start, goal, meta, { cell = 0.43, maxExpanded = 18000 } = {}) {
  const origin = { x: Math.round(start.x / cell), z: Math.round(start.z / cell) };
  const key = (x, z, h) => `${x},${z},${h}`,
    heading = (Math.round(start.yaw / (Math.PI / 4)) + 8) % 8;
  const first = {
    ...origin,
    h: heading,
    wx: start.x,
    wz: start.z,
    yaw: start.yaw,
    g: 0,
    f: Math.hypot(goal.x - start.x, goal.z - start.z),
    parent: null,
  };
  const open = new Heap(),
    best = new Map();
  open.push(first);
  best.set(key(first.x, first.z, first.h), 0);
  let expanded = 0,
    found = null;
  while (open.size && expanded++ < maxExpanded) {
    const n = open.pop();
    if (n.g > best.get(key(n.x, n.z, n.h)) + 0.00001) continue;
    if (Math.hypot(n.wx - goal.x, n.wz - goal.z) < cell * 0.9) {
      found = n;
      break;
    }
    for (let h = 0; h < 8; h++) {
      const [dx, dz] = DIRS[h],
        x = n.x + dx,
        z = n.z + dz,
        wx = x * cell,
        wz = z * cell,
        yaw = angle(h);
      if (wx < 1 || wx > meta.width - 1 || wz > -1 || wz < -meta.depth + 1) continue;
      if (!edgeClear({ x: n.wx, z: n.wz }, { x: wx, z: wz }, n.yaw, yaw, meta)) continue;
      const g = n.g + Math.hypot(wx - n.wx, wz - n.wz) + Math.abs(wrapAngle(yaw - n.yaw)) * 0.1,
        k = key(x, z, h);
      if (g >= (best.get(k) ?? Infinity) - 0.00001) continue;
      best.set(k, g);
      open.push({
        x,
        z,
        h,
        wx,
        wz,
        yaw,
        g,
        f: g + Math.hypot(wx - goal.x, wz - goal.z),
        parent: n,
      });
    }
  }
  if (!found) return { points: [], expanded, reachable: false };
  const points = [];
  while (found.parent) {
    points.push({ x: found.wx, z: found.wz });
    found = found.parent;
  }
  points.reverse();
  const end = points.at(-1) || start,
    prev = points.length > 1 ? points.at(-2) : start;
  const fromYaw = points.length ? Math.atan2(end.x - prev.x, end.z - prev.z) : start.yaw,
    toYaw = Math.atan2(goal.x - end.x, goal.z - end.z);
  if (
    Math.hypot(goal.x - end.x, goal.z - end.z) > 0.000001 &&
    edgeClear(end, goal, fromYaw, toYaw, meta)
  )
    points.push({ x: goal.x, z: goal.z });
  return { points, expanded, reachable: true };
}
export function nearestDestination(point, start, meta) {
  for (let ring = 0; ring <= 6; ring++)
    for (let i = 0; i < (ring ? 16 : 1); i++) {
      const a = (i * Math.PI) / 8,
        r = ring * 0.3,
        x = point.x + Math.cos(a) * r,
        z = point.z + Math.sin(a) * r,
        yaw = Math.atan2(x - start.x, z - start.z);
      if (!blocked(x, z, yaw, meta)) return { x, z };
    }
  return null;
}
export class MouseNavigator {
  constructor(meta) {
    this.meta = meta;
    this.points = [];
    this.target = null;
    this.onArrival = null;
    this.active = false;
    this.stuck = 0;
    this.lastPlan = null;
  }
  go(motor, target, onArrival = null, retries = 0) {
    this.cancel();
    this.retries = retries;
    this.error = null;
    const plan = findPath(motor, target, this.meta);
    this.lastPlan = { ...plan, points: plan.points.map((p) => ({ ...p })) };
    if (!plan.reachable) return false;
    this.points = plan.points;
    this.target = { ...target };
    this.onArrival = onArrival;
    this.active = true;
    this.stuck = 0;
    if (!this.points.length) this.finish();
    return true;
  }
  cancel() {
    this.active = false;
    this.points = [];
    this.onArrival = null;
    this.target = null;
    this.stuck = 0;
    this.retries = 0;
  }
  finish() {
    const callback = this.onArrival;
    this.cancel();
    callback?.();
  }
  update(motor, elapsed) {
    if (!this.active) {
      motor.moving = false;
      return;
    }
    const dt = Math.max(0, Math.min(Number.isFinite(elapsed) ? elapsed : 0, 0.5)),
      start = { x: motor.x, z: motor.z },
      steps = Math.ceil(dt / 0.025);
    for (let i = 0; i < steps && this.active; i++) {
      let remaining = dt / steps;
      while (remaining > 0.000000001 && this.active) {
        const p = this.points[0];
        if (!p) {
          this.finish();
          break;
        }
        const dx = p.x - motor.x,
          dz = p.z - motor.z,
          distance = Math.hypot(dx, dz);
        // Reaching a waypoint costs no frame. Spend the remaining time on the next
        // segment instead of reporting a stationary frame and restarting the gait.
        if (distance < 0.000001) {
          this.points.shift();
          continue;
        }
        if (motor.speed <= 0) break;
        const duration = Math.min(remaining, distance / motor.speed),
          old = { x: motor.x, z: motor.z, yaw: motor.yaw };
        const next = motor.stepDirection(
          duration,
          { x: dx / distance, z: dz / distance },
          1,
          distance,
        );
        const moved = resolveStep(old, next, this.meta);
        motor.x = moved.x;
        motor.z = moved.z;
        motor.yaw = moved.yaw;
        remaining -= duration;
        if (Math.hypot(p.x - motor.x, p.z - motor.z) < 0.000001) this.points.shift();
        if (Math.hypot(motor.x - old.x, motor.z - old.z) < next.distance - 0.000001) break;
      }
    }
    motor.moving = Math.hypot(motor.x - start.x, motor.z - start.z) > 0.000001;
    this.stuck = motor.moving ? 0 : this.stuck + dt;
    if (this.stuck > 1.1) {
      const goal = this.target,
        cb = this.onArrival,
        retries = this.retries + 1;
      this.stuck = 0;
      if (retries > 2 || (goal && !this.go(motor, goal, cb, retries))) {
        this.cancel();
        this.error = '路径被挡住了，请换一个位置';
      }
    }
  }
  getState() {
    return {
      active: this.active,
      target: this.target,
      remaining: this.points.length,
      points: this.points.map((p) => ({ ...p })),
      error: this.error || null,
    };
  }
}
