/* The small loading UI runs independently of the WebGL game bundle. */
(() => {
  const screen = document.querySelector('#loading-status');
  if (!screen) return;
  const copy = document.querySelector('#loading-copy'),
    retry = document.querySelector('#retry-loading'),
    slow = document.querySelector('#boot-slow'),
    error = document.querySelector('#boot-error'),
    stage = document.querySelector('#stage');
  const done = new Set();
  let state = 'loading',
    slowTimer,
    fadeTimer;
  function render() {
    if (state !== 'loading') return;
    copy.textContent = done.has('lights')
      ? '准备好了，欢迎回家。'
      : done.has('room') && done.has('avatar')
        ? '正在点亮小屋…'
        : done.has('room')
          ? '房间准备好了，等小伙伴进门…'
          : done.has('avatar')
            ? '小伙伴到了，正在布置房间…'
            : '正在布置房间，迎接小伙伴…';
  }
  function release() {
    screen.hidden = true;
    document.body.classList.remove('is-booting');
    stage.inert = false;
    state = 'ready';
    screen.dataset.state = 'ready';
    if (screen.contains(document.activeElement))
      stage.querySelector('canvas')?.focus({ preventScroll: true });
  }
  function finish() {
    if (state === 'leaving' || state === 'ready') return;
    clearTimeout(slowTimer);
    clearTimeout(fadeTimer);
    state = 'loading';
    for (const key of ['room', 'avatar', 'lights']) done.add(key);
    render();
    slow.hidden = true;
    error.hidden = true;
    retry.hidden = true;
    state = 'leaving';
    screen.dataset.state = state;
    screen.classList.add('is-leaving');
    fadeTimer = setTimeout(
      release,
      matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 340,
    );
  }
  function fail(message = '小屋暂时没能打开。请检查网络，再试一次。') {
    if (state === 'ready') return;
    clearTimeout(slowTimer);
    clearTimeout(fadeTimer);
    state = 'error';
    screen.hidden = false;
    screen.classList.remove('is-leaving');
    screen.dataset.state = state;
    copy.textContent = '再给小屋一次准备的机会。';
    error.textContent = message;
    error.hidden = false;
    slow.hidden = true;
    retry.hidden = false;
  }
  window.roomBoot = {
    mark: (key) => {
      if (state === 'loading') {
        done.add(key);
        render();
      }
    },
    finish,
    fail,
    getState: () => ({ state, completed: [...done], visible: !screen.hidden }),
  };
  addEventListener(
    'error',
    (event) => {
      const script =
        event.target instanceof HTMLScriptElement && event.target.hasAttribute('data-game-entry');
      if (
        script ||
        (!window.roomGameReady && /\/(?:src\/|assets\/js\/)/.test(event.filename || ''))
      )
        fail();
    },
    true,
  );
  slowTimer = setTimeout(() => {
    if (state === 'loading') {
      slow.hidden = false;
      retry.hidden = false;
    }
  }, 18000);
  render();
  if (window.roomBootError) fail(window.roomBootError);
  else if (window.roomGameReady) finish();
})();
