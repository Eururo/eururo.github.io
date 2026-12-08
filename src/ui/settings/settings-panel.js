import { $ } from '../../shared/dom.js';
import { updateHud } from '../hud/hud.js';
import { preferencesAvailable } from '../../features/persistence/preferences.js';
const PREF_KEY = 'little-room-interface-v7';

export class GameShell {
  constructor(game) {
    this.game = game;
    this.dialog = $('#settings-dialog');
    this.opened = false;
    this.ready = false;
    this.hintTime = 0;
    this.hintDismissed = false;
    this.lastWeather = '';
    this.lastTitle = '';
    this.lastMusicVolume = null;
    this.ranges = [...document.querySelectorAll('input[type=range]')];
    try {
      const pref = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
      $('#follow').checked = pref.follow === true;
      $('#show-hints').checked = pref.hints !== false;
    } catch {}
    $('#open-settings').addEventListener('click', () => this.open());
    $('#close-settings').addEventListener('click', () => this.close());
    this.dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      this.close();
    });
    this.dialog.addEventListener('click', (e) => {
      const b = this.dialog.getBoundingClientRect();
      if (
        e.target === this.dialog &&
        (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
      )
        this.close();
    });
    this.onKey = (e) => {
      if (!this.opened) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.close();
      }
    };
    addEventListener('keydown', this.onKey, true);
    for (const button of document.querySelectorAll('[data-settings-tab]')) {
      button.addEventListener('click', () => this.selectTab(button.dataset.settingsTab));
      button.addEventListener('keydown', (e) => {
        const tabs = [...document.querySelectorAll('[data-settings-tab]')],
          index = tabs.indexOf(button);
        let next;
        if (e.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
        else if (e.key === 'ArrowLeft') next = tabs[(index + tabs.length - 1) % tabs.length];
        else if (e.key === 'Home') next = tabs[0];
        else if (e.key === 'End') next = tabs.at(-1);
        else return;
        e.preventDefault();
        e.stopPropagation();
        this.selectTab(next.dataset.settingsTab);
        next.focus();
      });
    }
    for (const button of document.querySelectorAll('[data-weather]'))
      button.addEventListener('click', () => {
        const select = $('#environment-select');
        select.value = button.dataset.weather;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
    for (const id of ['follow', 'show-hints'])
      $('#' + id).addEventListener('change', () => {
        try {
          localStorage.setItem(
            PREF_KEY,
            JSON.stringify({ follow: $('#follow').checked, hints: $('#show-hints').checked }),
          );
        } catch {}
        if (id === 'show-hints' && $('#show-hints').checked) {
          this.hintTime = 0;
          this.hintDismissed = false;
        }
      });
    $('#settings-music-volume').addEventListener('input', (e) => {
      const volume = $('#music-volume');
      volume.value = e.target.value;
      volume.dispatchEvent(new Event('input', { bubbles: true }));
    });
    $('#reset-view').addEventListener('click', () => {
      this.close();
      game.setView('overview');
    });
    $('#resume-automatic-expressions').addEventListener('click', () =>
      game.features.resumeAutomaticExpressions().catch((e) => game.toast(e.message)),
    );
    $('#now-playing').addEventListener('click', () => game.music.open());
  }
  setReady() {
    this.ready = true;
    if (window.roomBoot) window.roomBoot.finish();
    else {
      $('#loading-status').hidden = true;
      document.body.classList.remove('is-booting');
      $('#stage').inert = false;
    }
    $('#open-settings').disabled = false;
    this.update(0);
  }
  selectTab(id) {
    for (const button of document.querySelectorAll('[data-settings-tab]')) {
      const active = button.dataset.settingsTab === id;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      $('#panel-' + button.dataset.settingsTab).hidden = !active;
    }
    $('.settings-scroll').scrollTop = 0;
  }
  open() {
    if (!this.ready || this.opened || this.game.posters?.opened) return;
    const game = this.game;
    game.clearInput();
    game.navigator.cancel();
    game.travelKind = null;
    game.marker.visible = false;
    game.wheel.close();
    game.music.close();
    game.cancelCameraMotion();
    game.setHover(null);
    $('#hover-hint').hidden = true;
    this.opened = true;
    this.dialog.showModal();
    $('#open-settings').setAttribute('aria-expanded', 'true');
    $('.game-hud').classList.add('is-muted');
    this.update(0);
  }
  close() {
    if (!this.opened) return;
    this.opened = false;
    this.dialog.close();
    $('#open-settings').setAttribute('aria-expanded', 'false');
    $('.game-hud').classList.remove('is-muted');
    $('#open-settings').focus({ preventScroll: true });
    this.update(0);
  }
  dismissHint() {
    this.hintDismissed = true;
    $('#welcome-hint').hidden = true;
  }
  update(dt) {
    if (!this.ready) return;
    const game = this.game,
      mode = game.getMode(),
      features = game.features.getState(),
      weather = features.environment,
      music = game.music.getState();
    const saveNote = $('#local-save-note');
    if (saveNote) {
      const note = preferencesAvailable()
        ? '设置和位置会自动保存在此浏览器，刷新后恢复。海报与本地 MP3 也只保存在本机；清除网站数据会移除存档。'
        : '浏览器暂不允许保存，当前修改只在本页生效。请检查网站存储权限或空间。';
      if (saveNote.textContent !== note) saveNote.textContent = note;
    }
    const preference = features.expressionBehavior,
      expressionNames = {
        default: '默认',
        happy: '开心',
        wink: '眨眼',
        sleepy: '困倦',
        surprised: '惊讶',
      },
      note =
        preference.wakeDefault && preference.manualLocked
          ? '起床后使用默认表情。可点角色换表情，或恢复自主表情。'
          : preference.manualLocked
            ? `已保留手选表情：${expressionNames[preference.manualId]}。小睡时困倦，起床时先切换默认表情。`
            : '自主散步、阅读时，偶尔开心或眨眼；小睡时保持困倦。';
    if ($('#automatic-expression-note').textContent !== note)
      $('#automatic-expression-note').textContent = note;
    $('#resume-automatic-expressions').hidden = !preference.manualLocked;
    updateHud(this, dt, { game, mode, weather, music });
    for (const input of this.ranges) {
      if (input._paintedValue === input.value) continue;
      input._paintedValue = input.value;
      input.style.setProperty(
        '--range-progress',
        `${((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100}%`,
      );
    }
  }
  getState() {
    return {
      ready: this.ready,
      settingsOpen: this.opened,
      tab: document.querySelector('[data-settings-tab][aria-selected=true]')?.dataset.settingsTab,
      hints: $('#show-hints').checked,
      follow: $('#follow').checked,
    };
  }
  dispose() {
    removeEventListener('keydown', this.onKey, true);
    if (this.opened) this.dialog.close();
  }
}
