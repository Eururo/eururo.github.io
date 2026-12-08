// Dimensions are in scene units; border width stays 0.06 on every side.
export function posterSize(spec, image, layout) {
  if (layout !== 'auto' || !image) return { width: spec.width, height: spec.height };
  if (image.width > image.height)
    return { width: 1.68, height: (1.68 * image.height) / image.width };
  const aspect = image.width / image.height,
    area = spec.width * spec.height,
    width = Math.sqrt(area * aspect),
    height = width / aspect,
    scale = Math.min(1, 2 / width, 1.5 / height);
  return { width: width * scale, height: height * scale };
}
