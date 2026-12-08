function circleBox(x, z, r, box) {
  const px = Math.max(box.min[0], Math.min(x, box.max[0])),
    pz = Math.max(box.min[1], Math.min(z, box.max[1]));
  return (x - px) ** 2 + (z - pz) ** 2 < r * r;
}
export function blocked(x, z, yaw, meta) {
  const circles = [
    [0, -0.03, 1.2],
    [0.63, -1.06, 0.76],
  ];
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  for (const [lx, lz, r] of circles) {
    const cx = x + c * lx + s * lz,
      cz = z - s * lx + c * lz;
    if (
      cx - r < 0.08 ||
      cx + r > meta.width - 0.08 ||
      cz + r > -0.08 ||
      cz - r < -meta.depth + 0.08
    )
      return true;
    for (const box of meta.colliders) if (circleBox(cx, cz, r, box)) return true;
  }
  return false;
}
export function resolveStep(old, next, meta) {
  if (!blocked(next.x, next.z, next.yaw, meta)) return next;
  for (const p of [
    { ...next, z: old.z },
    { ...next, x: old.x },
  ])
    if (!blocked(p.x, p.z, p.yaw, meta)) return p;
  return {
    ...next,
    x: old.x,
    z: old.z,
    yaw: blocked(old.x, old.z, next.yaw, meta) ? old.yaw : next.yaw,
    moving: false,
  };
}
