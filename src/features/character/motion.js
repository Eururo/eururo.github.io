import { resolveStep } from '../navigation/collision.js';

export const ROOM_WALK_SPEED = 2.1;
export const MOVEMENT_VERSION = '20261205-speed5';

// Consume slow visible frames in small collision steps instead of discarding
// elapsed time through CharacterMotor's per-step background-frame guard.
export function advanceMovement(motor, elapsed, keys, cameraForward, meta) {
  const dt = Math.max(0, Math.min(Number.isFinite(elapsed) ? elapsed : 0, 0.5));
  const startX = motor.x,
    startZ = motor.z;
  const steps = Math.ceil(dt / 0.025);
  for (let i = 0; i < steps; i++) {
    const old = { x: motor.x, z: motor.z, yaw: motor.yaw };
    const next = motor.step(dt / steps, keys, cameraForward);
    const result = resolveStep(old, next, meta);
    Object.assign(motor, { x: result.x, z: result.z, yaw: result.yaw });
  }
  motor.moving = Math.hypot(motor.x - startX, motor.z - startZ) > 0.000001;
  return dt;
}
