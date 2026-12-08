export const MOVEMENT_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowLeft',
  'ArrowDown',
  'ArrowRight',
]);

export function movementDirection(keys, cameraForward) {
  const forwardInput =
    Number(keys.has('KeyW') || keys.has('ArrowUp')) -
    Number(keys.has('KeyS') || keys.has('ArrowDown'));
  const rightInput =
    Number(keys.has('KeyD') || keys.has('ArrowRight')) -
    Number(keys.has('KeyA') || keys.has('ArrowLeft'));
  const length = Math.hypot(cameraForward.x, cameraForward.z);
  const forward =
    length > 1e-6 ? { x: cameraForward.x / length, z: cameraForward.z / length } : { x: 0, z: -1 };
  const x = forward.x * forwardInput - forward.z * rightInput;
  const z = forward.z * forwardInput + forward.x * rightInput;
  const magnitude = Math.hypot(x, z);
  return magnitude ? { x: x / magnitude, z: z / magnitude } : { x: 0, z: 0 };
}

export function wrapAngle(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export class CharacterMotor {
  constructor({ speed = 0.3, turnRate = 12 } = {}) {
    this.speed = speed;
    this.turnRate = turnRate;
    this.reset();
  }

  reset() {
    this.x = 0;
    this.z = 0;
    this.yaw = 0;
    this.moving = false;
  }

  step(elapsed, keys, cameraForward, speedScale = 1) {
    return this.stepDirection(elapsed, movementDirection(keys, cameraForward), speedScale);
  }

  // Keyboard and path-following share the same displacement and turning rules.
  stepDirection(elapsed, direction, speedScale = 1, maxDistance = Infinity) {
    const dt = Math.max(0, Math.min(Number.isFinite(elapsed) ? elapsed : 0, 0.1));
    this.moving = direction.x !== 0 || direction.z !== 0;
    const distance = this.moving ? Math.min(this.speed * speedScale * dt, maxDistance) : 0;
    this.x += direction.x * distance;
    this.z += direction.z * distance;
    if (this.moving) {
      const target = Math.atan2(direction.x, direction.z); // Model faces local +Z.
      this.yaw = wrapAngle(
        this.yaw + wrapAngle(target - this.yaw) * (1 - Math.exp(-this.turnRate * dt)),
      );
    }
    return { x: this.x, z: this.z, yaw: this.yaw, moving: this.moving, distance };
  }
}
