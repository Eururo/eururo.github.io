import { AmbientAudio } from '../features/audio/ambient-audio.js';
import { CharacterExpressions, EXPRESSIONS } from '../features/expressions/expressions.js';
import { WindowEnvironments, ENVIRONMENTS } from '../features/environment/weather.js';
import { LivingExpressions } from '../features/expressions/living-expressions.js';

export function createRoomFeatures({ scene, renderer, hemi, key, fill, textureLoader }) {
  const $ = (s) => document.querySelector(s),
    error = (e) => {
      $('#feature-error').textContent = e.message || String(e);
    };
  const expressionSelect = $('#expression-select'),
    environmentSelect = $('#environment-select'),
    audioButton = $('#audio-enable'),
    muteButton = $('#audio-mute'),
    volume = $('#audio-volume');
  const audio = new AmbientAudio((state) => {
    volume.value = String(Math.round(state.volume * 100));
    $('#volume-value').textContent = `${Math.round(state.volume * 100)}%`;
    audioButton.textContent = state.enabled ? '环境音：已开启' : '环境音：已关闭';
    audioButton.setAttribute('aria-pressed', String(state.enabled));
    muteButton.disabled = !state.enabled;
    muteButton.textContent = state.muted ? '取消静音' : '静音';
    muteButton.setAttribute('aria-pressed', String(state.muted));
    $('#audio-description').textContent = state.error
      ? '声音暂不可用，点击试听重试'
      : !state.enabled
        ? '已关闭 · 点击试听或调高音量开始播放'
        : state.muted
          ? '已静音 · 调高音量或点击试听恢复'
          : state.volume === 0
            ? '音量为 0%，调高音量即可听到'
            : state.contextState === 'running' && state.playing
              ? `${ENVIRONMENTS[state.environment].description.split(' · ')[1]} · 正在播放 · ${Math.round(state.volume * 100)}%`
              : ['not-created', 'suspended'].includes(state.contextState)
                ? '已记住声音设置 · 点击页面或按键后恢复环境音'
                : '正在准备声音…';
  });
  const expressions = new CharacterExpressions(
    renderer,
    (state) => {
      expressionSelect.disabled = state.targetCount === 0;
      expressionSelect.value = state.pending ? state.requested : state.current;
      $('#expression-description').textContent = state.pending
        ? '正在切换表情…'
        : `${EXPRESSIONS[state.current]}表情 · 三种姿势同步`;
    },
    { textureLoader },
  );
  const environment = new WindowEnvironments({
    scene,
    renderer,
    hemi,
    key,
    fill,
    audio,
    onChange: (state) => {
      environmentSelect.value = state.pending ? state.requested : state.current;
      $('#environment-description').textContent = state.pending
        ? '正在切换窗外场景…'
        : ENVIRONMENTS[state.current].description;
      if (state.error) error(new Error(state.error));
    },
  });
  const expressionBehavior = new LivingExpressions({
    apply: (id) => expressions.set(id),
    read: () => expressions.getState(),
    preload: (ids) => expressions.preload(ids),
  });
  const run = async (task) => {
    try {
      $('#feature-error').textContent = '';
      await task();
    } catch (e) {
      error(e);
    }
  };
  expressionSelect.addEventListener('change', () =>
    run(() => expressionBehavior.selectManual(expressionSelect.value)),
  );
  environmentSelect.addEventListener('change', () =>
    run(() => environment.set(environmentSelect.value)),
  );
  audioButton.addEventListener('click', () => run(() => audio.setEnabled(!audio.enabled)));
  muteButton.addEventListener('click', () => audio.setMuted(!audio.muted));
  volume.addEventListener('input', () =>
    run(async () => {
      const value = Number(volume.value) / 100;
      audio.setVolume(value);
      if (value > 0) {
        if (audio.muted) audio.setMuted(false);
        if (!audio.enabled || audio.context?.state !== 'running') await audio.setEnabled(true);
      }
    }),
  );
  $('#audio-preview').addEventListener('click', () =>
    run(async () => {
      if (audio.volume === 0) audio.setVolume(0.35);
      if (audio.muted) audio.setMuted(false);
      await audio.setEnabled(true);
    }),
  );
  let ready = false;
  return {
    registerAvatar: (root) => expressions.register(root),
    registerWindow: (mesh) => environment.registerWindow(mesh),
    registerLamps: (desk, bed) => environment.registerLamps(desk, bed),
    update: (dt) => {
      environment.update(dt);
      expressions.update(dt);
    },
    async initialize() {
      await environment.initialLoad;
      const query = new URLSearchParams(location.search),
        expression = query.get('expression'),
        weather = query.get('environment');
      if (Object.hasOwn(EXPRESSIONS, expression)) await expressionBehavior.selectManual(expression);
      else await expressionBehavior.initialize();
      if (Object.hasOwn(ENVIRONMENTS, weather) && environment.current !== weather)
        await environment.set(weather);
      audio.notify();
      ready = true;
      window.roomFeaturesReady = true;
    },
    setExpression: (id) => expressionBehavior.selectManual(id),
    resumeAutomaticExpressions: () => expressionBehavior.resumeAutomatic(),
    beginSleepExpression: () => expressionBehavior.enterSleep(),
    beginWakeExpression: () => expressionBehavior.beginWake(),
    endSleepExpression: () => expressionBehavior.leaveSleep(),
    getExpressionPreference: () => expressionBehavior.getState(),
    updateAutonomousExpressions: (dt, context) => expressionBehavior.update(dt, context),
    setEnvironment: (id) => environment.set(id),
    setColorAdjustments: (value) => environment.setColorAdjustments(value),
    resetColors: () => environment.resetColors(),
    setAudioEnabled: (enabled) => audio.setEnabled(enabled),
    setMuted: (value) => audio.setMuted(value),
    setVolume: (value) => audio.setVolume(value),
    getState: () => ({
      ready,
      expressions: expressions.getState(),
      expressionBehavior: expressionBehavior.getState(),
      environment: environment.getState(),
      audio: audio.getState(),
    }),
    dispose() {
      expressionBehavior.dispose();
      expressions.dispose();
      environment.dispose();
      audio.dispose();
    },
  };
}
