import { $ } from '../../shared/dom.js';
const weatherNames = { day: '白天', dusk: '黄昏', night: '夜晚', rain: '雨天', snow: '雪天' };
const weatherIcons = { day: 'sun', dusk: 'dusk', night: 'moon', rain: 'rain', snow: 'snow' };

export function updateHud(shell, dt, { game, mode, weather, music }) {
  const posterOpen = game.posters?.opened;
  const life = game.life?.getState(),
    subtitle = life?.active ? `${life.label} · 随时可以接管` : '留一点时间，给自己';
  if ($('#room-subtitle').textContent !== subtitle) $('#room-subtitle').textContent = subtitle;
  const current = weather.pending ? weather.requested : weather.current;
  if (current !== shell.lastWeather) {
    shell.lastWeather = current;
    $('#hud-weather-name').textContent = weatherNames[current] || '小屋';
    $('#hud-weather-icon').setAttribute('href', '#i-' + (weatherIcons[current] || 'dusk'));
    for (const button of document.querySelectorAll('[data-weather]'))
      button.setAttribute('aria-pressed', String(button.dataset.weather === current));
  }
  const volume = Math.round(music.volume * 100);
  if (volume !== shell.lastMusicVolume) {
    shell.lastMusicVolume = volume;
    $('#settings-music-volume').value = volume;
    $('#settings-music-value').textContent = volume + '%';
  }
  $('#pose-context').hidden =
    mode === 'walk' || shell.opened || music.open || game.wheel.opened || posterOpen;
  $('#pose-context-copy').textContent = mode === 'supine' ? '好好休息，做个好梦' : '安静读一会儿书';
  $('#now-playing').hidden =
    !music.playing || music.open || shell.opened || game.wheel.opened || posterOpen;
  if (music.title !== shell.lastTitle) {
    shell.lastTitle = music.title;
    $('#now-playing-title').textContent = music.title || '小屋的音乐';
    $('#now-playing').setAttribute(
      'aria-label',
      '查看正在播放的音乐：' + (music.title || '小屋的音乐'),
    );
  }
  if (!shell.opened && !music.open && !game.wheel.opened && !posterOpen) shell.hintTime += dt;
  const showHint =
    $('#show-hints').checked &&
    !shell.hintDismissed &&
    shell.hintTime < 10 &&
    mode === 'walk' &&
    !shell.opened &&
    !music.open &&
    !game.wheel.opened &&
    !game.navigator.active &&
    !posterOpen &&
    game.elapsed >= game.messageUntil;
  $('#welcome-hint').hidden = !showHint;
  $('#welcome-hint').classList.toggle('is-fading', shell.hintTime > 8.5);
}
