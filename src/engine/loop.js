export function createFrameLoop(renderer, update) {
  let last = performance.now();
  return {
    reset() {
      last = performance.now();
    },
    start() {
      renderer.setAnimationLoop(() => {
        const now = performance.now(),
          dt = Math.min(Math.max(0, (now - last) / 1000), 0.5);
        last = now;
        if (!document.hidden) update(dt);
      });
    },
    stop() {
      renderer.setAnimationLoop(null);
    },
  };
}
