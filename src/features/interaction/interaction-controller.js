import * as THREE from 'three';
import { MOVEMENT_CODES } from '../character/movement.js';
import { MouseNavigator, nearestDestination } from '../navigation/mouse-navigation.js';
import { EmotionWheel } from '../expressions/expression-wheel.js';
import { MusicPlayer } from '../audio/music-player.js';
import { createRecordPlayer } from '../audio/record-player.js';
import { GameShell } from '../../ui/settings/settings-panel.js';
import { PosterEditor } from '../posters/poster-editor.js';
import { AutonomousLife } from '../autonomy/autonomous-life.js';

const $ = (s) => document.querySelector(s),
  APPROACH = {
    reading: { x: 5.8, z: -11.0, yaw: -Math.PI / 2 },
    supine: { x: 16, z: -7.4, yaw: Math.PI },
    recordplayer: { x: 12.74, z: -11.75, yaw: Math.PI },
  };
const names = {
  reading: '坐下读书',
  supine: '躺下睡觉',
  recordplayer: '打开唱片机',
  character: '换个表情',
  floor: '走到这里',
  poster: '更换海报图片',
};

export class RoomGame {
  constructor(options) {
    Object.assign(this, options);
    this.navigator = new MouseNavigator(this.meta);
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.down = null;
    this.elapsed = 0;
    this.messageUntil = 0;
    this.hover = null;
    this.highlighted = [];
    this.materialCache = new Map();
    this.exitPoint = null;
    this.preSleepExpression = 'default';
    this.sleeping = false;
    this.cameraTween = null;
    this.travelKind = null;
    this.modeEpoch = 0;
    this.music = new MusicPlayer();
    this.record = createRecordPlayer(this.room, this.meta);
    this.semanticTargets = new Map(
      this.meta.colliders.map((b) => [
        b.name,
        { name: `Interaction_${b.name}`, semantic: true, bounds: b },
      ]),
    );
    const shape = new THREE.Shape();
    shape.moveTo(-0.5, -0.5);
    shape.lineTo(0.5, -0.5);
    shape.lineTo(0.5, 0.5);
    shape.lineTo(-0.5, 0.5);
    shape.closePath();
    this.hoverFrame = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(shape.getPoints()),
      new THREE.LineBasicMaterial({
        color: '#b59acb',
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      }),
    );
    this.hoverFrame.rotation.x = -Math.PI / 2;
    this.hoverFrame.visible = false;
    this.hoverFrame.userData.ui = true;
    this.scene.add(this.hoverFrame);
    this.wheel = new EmotionWheel({
      onSelect: async (id) => {
        await this.features.setExpression(id);
        if (this.getMode() === 'supine') this.sleeping = id === 'sleepy';
        this.toast(
          `换成${{ default: '默认', happy: '开心', wink: '眨眼', sleepy: '困倦', surprised: '惊讶' }[id]}表情`,
        );
      },
      onClose: () => this.renderer.domElement.focus({ preventScroll: true }),
    });
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.19, 0.24, 40),
      new THREE.MeshBasicMaterial({
        color: '#c5aad9',
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.y = 0.075;
    this.marker.name = 'Movement_destination';
    this.marker.userData.ui = true;
    this.marker.visible = false;
    this.scene.add(this.marker);
    this.approach = { ...APPROACH, ...this.meta.interactionApproaches };
    this.bindInput();
    this.bindColors();
    this.shell = new GameShell(this);
    this.posters = new PosterEditor(this);
    this.life = new AutonomousLife(this, {
      isVisible: () => !document.hidden,
      blockedByUI: () =>
        this.shell.opened
          ? 'settings'
          : this.posters.opened
            ? 'poster-editor'
            : this.wheel.opened
              ? 'expression-menu'
              : this.music.opened
                ? 'music-player'
                : null,
    });
    document.querySelector('#autonomy-enable').checked = this.life.enabled;
    document
      .querySelector('#autonomy-enable')
      .addEventListener('change', (e) => this.life.setEnabled(e.target.checked));
    this.onUserActivity = (e) => {
      if (
        e.type === 'keydown' &&
        (e.isComposing || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key))
      )
        return;
      this.life.userIntent(e.type);
    };
    document.addEventListener('pointerdown', this.onUserActivity, true);
    document.addEventListener('wheel', this.onUserActivity, { capture: true, passive: true });
    window.addEventListener('keydown', this.onUserActivity, true);
    this.onLifeVisibility = () => {
      this.wakeKeys.clear();
      this.life.userIntent('visibility');
    };
    document.addEventListener('visibilitychange', this.onLifeVisibility);
  }
  async initialize({ deferReady = false } = {}) {
    await Promise.all([this.music.initialize(), this.posters.initialize()]);
    if (this.getMode() !== 'walk' && !this.exitPoint) this.onModeChange(this.getMode(), 'walk');
    if (!deferReady) this.setReady();
  }
  setReady() {
    window.roomGameReady = true;
    this.life.setReady();
    this.shell.setReady();
  }
  get wakePending() {
    return !!this.wakeTask || !!this.wakeReady;
  }
  prepareWake() {
    if (this.wakeReady) return Promise.resolve(true);
    if (this.wakeTask) return this.wakeTask.promise;
    this.sleeping = false;
    this.wheel.close();
    this.navigator.cancel();
    this.travelKind = null;
    this.clearInput();
    const task = { started: false, hold: 0, phase: 'opening-eyes' };
    task.promise = new Promise((resolve) => (task.resolve = resolve));
    this.wakeTask = task;
    $('#leave-furniture').disabled = true;
    $('#leave-furniture').textContent = '醒来中…';
    this.features
      .beginWakeExpression()
      .then((ok) => {
        if (this.wakeTask !== task) return;
        if (ok === false) {
          this.cancelWake(false);
          return;
        }
        task.started = true;
      })
      .catch((e) => {
        if (this.wakeTask === task) {
          this.cancelWake(true);
          this.toast(e.message);
        }
      });
    return task.promise;
  }
  updateWake(dt) {
    const task = this.wakeTask;
    if (!task) return;
    if (!this.features.getExpressionPreference().waking) {
      this.cancelWake(false);
      return;
    }
    const expression = this.features.getState().expressions;
    if (
      !task.started ||
      expression.pending ||
      expression.current !== 'default' ||
      expression.transition < 1
    ) {
      task.hold = 0;
      return;
    }
    task.phase = 'eyes-open';
    task.hold += dt;
    if (task.hold >= 0.18) {
      this.wakeTask = null;
      this.wakeReady = true;
      task.resolve(true);
    }
  }
  cancelWake(restoreSleep = true) {
    const task = this.wakeTask;
    this.wakeTask = null;
    this.wakeReady = false;
    if (task) task.resolve(false);
    this.wakeKeys?.clear();
    $('#leave-furniture').disabled = this.getMode() === 'walk';
    $('#leave-furniture').textContent = this.getMode() === 'supine' ? '起床' : '离开椅子';
    if (this.getMode() === 'supine') {
      if (restoreSleep) {
        this.sleeping = true;
        this.features.beginSleepExpression().catch((e) => this.toast(e.message));
      } else {
        const e = this.features.getState().expressions;
        this.sleeping = (e.pending ? e.requested : e.current) === 'sleepy';
      }
    }
  }
  toast(text, duration = 3.2) {
    $('#interaction-message').textContent = text;
    this.messageUntil = this.elapsed + duration;
  }
  getActor() {
    return this.getActors()[this.getMode()];
  }
  actorAnchor() {
    const actor = this.getActor();
    if (!actor) return null;
    if (this.getMode() === 'walk')
      return this.walkerRoot.localToWorld(new THREE.Vector3(0, 3.55, 0));
    const head = actor.getObjectByName(
      this.getMode() === 'reading' ? 'Reading_Head' : 'Supine_Head',
    );
    if (!head) return null;
    head.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(head, true),
      point = box.getCenter(new THREE.Vector3());
    point.y = box.max.y + 0.24;
    return point;
  }
  project(point) {
    const v = point.clone().project(this.camera),
      rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + ((v.x + 1) * rect.width) / 2,
      y: rect.top + ((1 - v.y) * rect.height) / 2,
      visible: v.z >= -1 && v.z <= 1,
    };
  }
  openExpressions() {
    this.life?.userIntent('expression');
    if (this.wakeTask) this.cancelWake(true);
    if (!this.getActor()) return;
    this.clearInput();
    this.navigator.cancel();
    this.travelKind = null;
    this.cancelCameraMotion();
    this.setHover(null);
    $('#hover-hint').hidden = true;
    this.wheel.open(this.features.getState().expressions.current);
    this.positionOverlays();
  }
  hit(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      (-(clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.scene.updateMatrixWorld(true);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const active = this.getActor();
    const targets = [this.room, active].filter(Boolean);
    for (const intersection of this.raycaster.intersectObjects(targets, true)) {
      const object = intersection.object;
      if (object.userData.ui || !this.isVisible(object)) continue;
      let node = object;
      while (node) {
        if (node === active) return { kind: 'character', root: active, point: intersection.point };
        if (node.userData.interactionType === 'poster')
          return {
            kind: 'poster',
            posterId: node.userData.posterId,
            root: node,
            point: intersection.point,
          };
        if (node.userData.interactionType === 'recordplayer')
          return { kind: 'recordplayer', root: node, point: intersection.point };
        node = node.parent;
      }
      node = object;
      while (node && node !== this.room) {
        if (/^Room_(desk|chair|bookstand|reading_book|book_pages|book_support)/i.test(node.name))
          return { kind: 'reading', root: node, point: intersection.point };
        if (/^Room_(bed(?:_|$)|mattress|headboard|pillow|duvet)/i.test(node.name))
          return { kind: 'supine', root: node, point: intersection.point };
        if (/^Room_(floor|rug)/i.test(node.name))
          return { kind: 'floor', root: node, point: intersection.point };
        node = node.parent;
      }
      // Most original furnishings were merged into Room_solid for web performance.
      // Recover interaction semantics from the actual hit surface and layout boxes.
      const p = intersection.point,
        normal = intersection.face?.normal.clone().transformDirection(object.matrixWorld);
      if (p.y < 0.1 && normal?.y > 0.55) return { kind: 'floor', root: object, point: p };
      for (const b of this.meta.colliders)
        if (
          p.y > 0.1 &&
          p.x >= b.min[0] - 0.08 &&
          p.x <= b.max[0] + 0.08 &&
          p.z >= b.min[1] - 0.08 &&
          p.z <= b.max[1] + 0.08
        ) {
          if (b.name === 'desk' || b.name === 'chair')
            return { kind: 'reading', root: this.semanticTargets.get(b.name), point: p };
          if (b.name === 'bed')
            return { kind: 'supine', root: this.semanticTargets.get(b.name), point: p };
        }
      // A wall or unrelated furnishing occludes the floor: do not walk through it.
      return { kind: 'blocked', root: object, point: intersection.point };
    }
    return null;
  }
  isVisible(object) {
    let node = object;
    while (node) {
      if (!node.visible) return false;
      node = node.parent;
    }
    return true;
  }
  bindInput() {
    const canvas = this.renderer.domElement;
    this.onDown = (e) => {
      if (e.button !== 0) return;
      this.down = { x: e.clientX, y: e.clientY, id: e.pointerId };
      this.cameraTween = null;
    };
    this.onUp = (e) => {
      const d = this.down;
      this.down = null;
      if (!d || d.id !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
      const hit = this.hit(e.clientX, e.clientY);
      this.clickHit(hit);
    };
    this.onMove = (e) => {
      if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 6) {
        canvas.style.cursor = 'grabbing';
        this.setHover(null);
        return;
      }
      const hit = this.hit(e.clientX, e.clientY);
      this.setHover(hit);
      const hint = $('#hover-hint');
      hint.hidden = !hit || !names[hit.kind] || hit.kind === 'floor';
      if (!hint.hidden) {
        hint.textContent = names[hit.kind];
        hint.style.left = `${Math.min(innerWidth - 150, e.clientX + 16)}px`;
        hint.style.top = `${Math.min(innerHeight - 45, e.clientY + 14)}px`;
      }
      canvas.style.cursor = hit && names[hit.kind] ? 'pointer' : 'grab';
    };
    this.onOut = () => {
      this.down = null;
      this.setHover(null);
      $('#hover-hint').hidden = true;
      canvas.style.cursor = 'grab';
    };
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerleave', this.onOut);
    canvas.addEventListener('pointercancel', this.onOut);
    this.onKey = (e) => {
      if (document.body.classList.contains('is-booting')) return;
      if (this.shell?.opened || this.posters?.opened) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        if (this.wheel.opened) this.wheel.close();
        else if (this.music.opened) this.music.close();
        else if (this.getMode() !== 'walk') this.setMode('walk');
        else {
          this.navigator.cancel();
          this.travelKind = null;
          this.marker.visible = false;
          this.toast('已取消移动');
        }
        return;
      }
      if (e.target.closest?.('#music-panel:not([hidden])')) return;
      if (e.target.closest?.('input,select,textarea,[contenteditable]')) return;
      if (
        e.target.closest?.('#expression-wheel') &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)
      )
        return;
      if (MOVEMENT_CODES.has(e.code)) {
        this.wheel.close();
        this.navigator.cancel();
        this.travelKind = null;
        this.marker.visible = false;
        if (this.getMode() !== 'walk') {
          this.wakeKeys.add(e.code);
          const leave = this.setMode('walk');
          if (leave?.then)
            leave.then((ok) => {
              if (ok && this.getMode() === 'walk' && !this.shell.opened && !this.posters.opened)
                for (const code of this.wakeKeys) this.keys.add(code);
            });
        }
      }
    };
    this.wakeKeys = new Set();
    this.onWakeKeyUp = (e) => this.wakeKeys.delete(e.code);
    this.onWakeBlur = () => this.wakeKeys.clear();
    addEventListener('keyup', this.onWakeKeyUp, true);
    addEventListener('blur', this.onWakeBlur);
    addEventListener('keydown', this.onKey, true);
    $('#open-emotions').addEventListener('click', () => this.openExpressions());
    $('#leave-furniture').addEventListener('click', () => this.setMode('walk'));
    this.onOutside = (e) => {
      if (this.wheel.opened && !e.target.closest('#expression-wheel,#open-emotions,canvas'))
        this.wheel.close();
    };
    document.addEventListener('pointerdown', this.onOutside);
  }
  clickHit(hit) {
    if (!hit) return;
    this.shell.dismissHint();
    if (hit.kind === 'character') {
      this.openExpressions();
      return;
    }
    if (hit.kind === 'poster') {
      this.posters.open(hit.posterId);
      return;
    }
    this.wheel.close();
    if (hit.kind === 'reading' || hit.kind === 'supine' || hit.kind === 'recordplayer') {
      this.interact(hit.kind);
      return;
    }
    if (hit.kind === 'floor') {
      const move = () => {
        const target = nearestDestination(hit.point, this.motor, this.meta);
        if (!target || !this.go(target)) this.toast('这里暂时过不去，试试空旷的地面');
      };
      if (this.getMode() !== 'walk') {
        const leave = this.setMode('walk');
        if (leave?.then)
          leave.then((ok) => {
            if (ok) move();
          });
        else move();
      } else move();
      return;
    }
    this.toast('点击空旷地面移动，书桌、椅子、床和唱片机可以互动');
  }
  go(target, onArrival = null, { autonomous = false } = {}) {
    if (this.getMode() !== 'walk') {
      const leave = this.setMode('walk', { autonomous });
      return leave?.then
        ? leave.then((ok) => ok !== false && this.go(target, onArrival, { autonomous }))
        : this.go(target, onArrival, { autonomous });
    }
    if (!autonomous) this.life?.userIntent('movement-command');
    this.clearInput({ preserveMotion: this.getMode() === 'walk' && this.motor.moving });
    if (!this.navigator.go(this.motor, target, onArrival)) return false;
    this.marker.position.set(target.x, 0.075, target.z);
    this.marker.visible = this.navigator.active;
    return true;
  }
  interact(kind, { autonomous = false } = {}) {
    if (!autonomous) this.life?.userIntent('interaction');
    if (!this.approach[kind]) return false;
    if (kind === 'recordplayer') {
      this.music.open();
      this.toast('唱片机已打开，可以播放测试曲或选择本地 MP3');
      return true;
    }
    if (this.getMode() === 'supine' && kind === 'supine' && this.wakeTask) {
      this.cancelWake(true);
      return true;
    }
    if (this.getMode() === kind) {
      this.toast(
        kind === 'reading' ? '已经坐好，可以继续读书或换个表情' : '正在休息，点击起床可以离开',
      );
      return true;
    }
    if (this.getMode() !== 'walk') {
      const leave = this.setMode('walk', { autonomous });
      if (leave?.then)
        return leave.then((ok) => ok !== false && this.interact(kind, { autonomous }));
    }
    this.travelKind = kind;
    if (
      !this.go(
        this.approach[kind],
        () => {
          this.travelKind = null;
          this.setMode(kind, { autonomous });
          this.toast(kind === 'reading' ? '坐好了，读一会儿书吧' : '晚安，好好休息');
        },
        { autonomous },
      )
    ) {
      this.travelKind = null;
      if (!autonomous) this.toast('家具前的路径被挡住了，请先走到空旷位置');
      return false;
    }
    if (this.navigator.active)
      this.toast(kind === 'reading' ? '正在走向椅子，准备阅读' : '正在走向床边，准备休息', 5);
    return true;
  }
  onModeChange(next, previous) {
    this.messageUntil = this.elapsed;
    $('#interaction-message').textContent = '';
    this.navigator.cancel();
    this.marker.visible = false;
    this.travelKind = null;
    this.wheel.close();
    this.setHover(null);
    $('#leave-furniture').disabled = next === 'walk';
    $('#leave-furniture').textContent =
      next === 'supine' ? '起床' : next === 'reading' ? '离开椅子' : '起身 / 起床';
    const epoch = ++this.modeEpoch;
    if (next === 'supine' && previous !== 'supine') {
      this.preSleepExpression = this.features.getExpressionPreference().preferred;
      this.sleeping = true;
      this.exitPoint = { ...this.approach.supine };
      this.features.beginSleepExpression().catch((e) => {
        if (epoch === this.modeEpoch) this.toast(e.message);
      });
    } else if (previous === 'supine' && next !== 'supine') {
      this.wakeReady = false;
      this.sleeping = false;
      this.features.endSleepExpression().catch((e) => {
        if (epoch === this.modeEpoch) this.toast(e.message);
      });
    }
    if (next === 'reading') this.exitPoint = { ...this.approach.reading };
    if (next === 'walk' && previous !== 'walk' && this.exitPoint) {
      Object.assign(this.motor, this.exitPoint, { moving: false });
      this.walkerRoot.position.set(this.motor.x, 0, this.motor.z);
      this.walkerRoot.rotation.y = this.motor.yaw;
    }
  }
  cancelCameraMotion() {
    this.cameraTween = null;
    // Consume orbit inertia, then restore the view. Otherwise a head-anchored menu
    // keeps drifting after the player has stopped dragging the camera.
    const position = this.camera.position.clone(),
      target = this.controls.target.clone(),
      damping = this.controls.enableDamping;
    this.controls.enableDamping = false;
    this.controls.update();
    this.camera.position.copy(position);
    this.controls.target.copy(target);
    this.controls.update();
    this.controls.enableDamping = damping;
  }
  setHover(hit) {
    if (this.hover?.root === hit?.root && this.hover?.kind === hit?.kind) return;
    for (const mesh of this.highlighted) {
      const record = this.materialCache.get(mesh);
      if (record) mesh.material = record.original;
    }
    this.highlighted = [];
    this.hover = hit;
    this.hoverFrame.visible = false;
    if (!hit || !['reading', 'supine', 'recordplayer', 'poster'].includes(hit.kind)) return;
    if (hit.root.semantic) {
      const b = hit.root.bounds;
      this.hoverFrame.position.set((b.min[0] + b.max[0]) / 2, 0.075, (b.min[1] + b.max[1]) / 2);
      this.hoverFrame.scale.set(b.max[0] - b.min[0] + 0.16, b.max[1] - b.min[1] + 0.16, 1);
      this.hoverFrame.visible = true;
      return;
    }
    const highlightRoot = hit.kind === 'poster' ? this.posters.frameFor(hit.posterId) : hit.root;
    highlightRoot.traverse((mesh) => {
      if (!mesh.isMesh) return;
      let record = this.materialCache.get(mesh);
      if (!record) {
        const original = mesh.material,
          highlight = (Array.isArray(original) ? original : [original]).map((m) => {
            const v = m.clone();
            if (v.emissive) {
              v.emissive.set('#563564');
              v.emissiveIntensity = 0.32;
            }
            return v;
          });
        record = { original, highlight: Array.isArray(original) ? highlight : highlight[0] };
        this.materialCache.set(mesh, record);
      }
      mesh.material = record.highlight;
      this.highlighted.push(mesh);
    });
  }
  bindColors() {
    const sync = () => {
      const c = this.features.getState().environment.colors;
      $('#room-brightness').value = Math.round(c.brightness * 100);
      $('#room-warmth').value = Math.round(c.warmth * 100);
      $('#room-tint').value = c.tint;
      $('#room-tint-strength').value = Math.round(c.strength * 100);
      $('#room-brightness-value').textContent = `${Math.round(c.brightness * 100)}%`;
      $('#room-warmth-value').textContent =
        c.warmth === 0 ? '中性' : c.warmth > 0 ? '偏暖' : '偏冷';
      $('#room-tint-value').textContent = `${Math.round(c.strength * 100)}%`;
    };
    for (const id of ['room-brightness', 'room-warmth', 'room-tint-strength'])
      $('#' + id).addEventListener('input', () => {
        this.features.setColorAdjustments({
          brightness: Number($('#room-brightness').value) / 100,
          warmth: Number($('#room-warmth').value) / 100,
          strength: Number($('#room-tint-strength').value) / 100,
        });
        sync();
      });
    $('#room-tint').addEventListener('input', () => {
      const strength = Number($('#room-tint-strength').value) / 100;
      this.features.setColorAdjustments({
        tint: $('#room-tint').value,
        strength: strength || 0.25,
      });
      sync();
    });
    $('#reset-colors').addEventListener('click', () => {
      this.features.resetColors();
      sync();
      this.toast('已恢复当前天气的原始配色');
    });
    const presets = {
      warm: { warmth: 0.3, tint: '#ffd6b2', strength: 0.1 },
      cool: { warmth: -0.3, tint: '#c5d9fa', strength: 0.12 },
      lavender: { warmth: 0, tint: '#c8ade5', strength: 0.3 },
    };
    for (const button of document.querySelectorAll('[data-color-preset]'))
      button.addEventListener('click', () => {
        this.features.setColorAdjustments(presets[button.dataset.colorPreset]);
        sync();
      });
    sync();
  }
  positionOverlays() {
    const anchor = this.actorAnchor();
    if (!anchor) return;
    const p = this.project(anchor);
    if (this.wheel.opened) {
      this.wheel.position(p.x, p.y - 60);
      this.wheel.setCurrent(this.features.getState().expressions.current);
    }
    const zzz = $('#sleep-zzz');
    let sleepPoint = null;
    if (this.getMode() === 'supine' && this.sleeping) {
      const actor = this.getActor();
      actor.updateWorldMatrix(true, false);
      const headward = new THREE.Vector3(0, 0, -1).transformDirection(actor.matrixWorld);
      sleepPoint = this.project(anchor.clone().addScaledVector(headward, 0.25));
    }
    // Projecting reads layout. Keep the visible element in place while calculating
    // its anchor, so its CSS animations are not cancelled and restarted each frame.
    const visible =
      sleepPoint?.visible &&
      sleepPoint.x >= 0 &&
      sleepPoint.x <= innerWidth &&
      sleepPoint.y >= 0 &&
      sleepPoint.y <= innerHeight;
    const hidden = !visible;
    if (zzz.hidden !== hidden) zzz.hidden = hidden;
    if (!hidden) {
      zzz.style.left = `${Math.max(8, Math.min(innerWidth - 84, sleepPoint.x + 24))}px`;
      zzz.style.top = `${Math.max(20, Math.min(innerHeight - 100, sleepPoint.y - 70))}px`;
    }
  }
  update(dt) {
    this.elapsed += dt;
    this.record.update(dt, this.music.getState().playing);
    if (this.navigator.error) {
      if (this.life.active) this.life.routeError();
      else this.toast(this.navigator.error);
      this.navigator.error = null;
      this.travelKind = null;
    }
    this.life.update(dt);
    this.updateWake(dt);
    if (this.posePending && this.posePending.ownerEpoch !== this.life.epoch) {
      this.posePending = null;
      this.travelKind = null;
    }
    this.features.updateAutonomousExpressions(dt, {
      autonomous: this.life.active,
      phase: this.life.phase,
      mode: this.getMode(),
      preparingSleep: this.travelKind === 'supine' || this.life.phase === 'approachingSleep',
    });
    if (
      this.getMode() === 'supine' &&
      this.life.active &&
      this.life.phase === 'sleeping' &&
      !this.wakeTask &&
      !this.wakeReady
    )
      this.sleeping = true;
    if (this.cameraTween) {
      const t = this.cameraTween;
      t.time = Math.min(1, t.time + dt / 0.6);
      const f = t.time * t.time * (3 - 2 * t.time);
      this.camera.position.lerpVectors(t.from.position, t.to.position, f);
      this.controls.target.lerpVectors(t.from.target, t.to.target, f);
      this.controls.update();
      if (t.time === 1) this.cameraTween = null;
    }
    this.marker.visible = this.navigator.active;
    if (this.marker.visible) {
      const pulse = 1 + 0.1 * Math.sin(this.elapsed * 5);
      this.marker.scale.setScalar(pulse);
    }
    this.positionOverlays();
    if (this.elapsed > this.messageUntil)
      $('#interaction-message').textContent = this.navigator.active
        ? '正在走向目标 · 按 WASD 可接管'
        : '';
    $('#interaction-message').hidden =
      !$('#interaction-message').textContent ||
      this.shell.opened ||
      this.music.opened ||
      this.wheel.opened ||
      this.posters.opened;
    this.shell.update(dt);
    this.posters.update();
  }
  getState() {
    return {
      ready: !!window.roomGameReady,
      interface: this.shell.getState(),
      autonomy: this.life.getState(),
      posters: this.posters.getState(),
      navigation: this.navigator.getState(),
      waking: this.wakePending,
      wakePhase: this.wakeTask?.phase || null,
      wheelOpen: this.wheel.opened,
      sleeping: this.sleeping,
      preSleepExpression: this.preSleepExpression,
      hover: this.hover?.kind || null,
      music: this.music.getState(),
      recordRotation: this.record.disc.rotation.y,
      travelKind: this.travelKind,
      posePending: this.posePending?.kind || null,
      colors: this.features.getState().environment.colors,
    };
  }
  dispose() {
    this.cancelWake(false);
    removeEventListener('keyup', this.onWakeKeyUp, true);
    removeEventListener('blur', this.onWakeBlur);
    this.life.dispose();
    document.removeEventListener('pointerdown', this.onUserActivity, true);
    document.removeEventListener('wheel', this.onUserActivity, true);
    window.removeEventListener('keydown', this.onUserActivity, true);
    document.removeEventListener('visibilitychange', this.onLifeVisibility);
    this.posters.dispose();
    this.shell.dispose();
    this.navigator.cancel();
    this.music.dispose();
    this.record.dispose();
    this.marker.geometry.dispose();
    this.marker.material.dispose();
    this.marker.removeFromParent();
    this.setHover(null);
    this.hoverFrame.geometry.dispose();
    this.hoverFrame.material.dispose();
    this.hoverFrame.removeFromParent();
    for (const record of this.materialCache.values())
      for (const m of Array.isArray(record.highlight) ? record.highlight : [record.highlight])
        m.dispose();
    const c = this.renderer.domElement;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerleave', this.onOut);
    c.removeEventListener('pointercancel', this.onOut);
    removeEventListener('keydown', this.onKey, true);
    document.removeEventListener('pointerdown', this.onOutside);
  }
}
