import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { posterSize } from './poster-layout.js';
const $ = (s) => document.querySelector(s),
  clamp = (v) => Math.max(-1, Math.min(1, v));
const DB_NAME = 'little-room-posters-v11',
  STORE = 'posters';
const toBlob = (canvas, type = 'image/jpeg', quality = 0.92) =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('图片处理失败，请选择另一张图片。'))),
      type,
      quality,
    ),
  );

export class PosterEditor {
  constructor(game) {
    this.game = game;
    this.items = new Map();
    this.dialog = $('#poster-dialog');
    this.preview = $('#poster-preview');
    this.opened = false;
    this.ready = false;
    this.busy = false;
    this.saving = false;
    this.epoch = 0;
    this.selected = null;
    this.draft = null;
    this.db = null;
    this.warning = '';
    this.drag = null;
    for (const spec of game.meta.posters || []) {
      const frame = game.room.getObjectByName(spec.frameNode),
        original = game.room.getObjectByName(spec.defaultNode);
      if (!frame || !original) throw new Error('海报画框未加载');
      const root = new THREE.Group();
      root.name = 'Poster_' + spec.id;
      root.userData.interactionType = 'poster';
      root.userData.posterId = spec.id;
      game.room.add(root);
      root.add(frame, original);
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(spec.width, spec.height),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 }),
      );
      plane.name = 'Poster_image_' + spec.id;
      plane.position.set(...spec.center);
      plane.rotation.y = spec.rotationY;
      plane.receiveShadow = true;
      plane.visible = false;
      root.add(plane);
      const frameBox = new THREE.Box3().setFromObject(frame, true),
        frameSize = frameBox.getSize(new THREE.Vector3()),
        frameCenter = frameBox.getCenter(new THREE.Vector3()),
        frameMaterial = (
          Array.isArray(frame.material) ? frame.material[0] : frame.material
        ).clone();
      const adaptiveFrame = new THREE.Mesh(
        new RoundedBoxGeometry(spec.width + 0.12, spec.height + 0.12, frameSize.x, 3, 0.025),
        frameMaterial,
      );
      adaptiveFrame.name = 'Poster_adaptive_frame_' + spec.id;
      adaptiveFrame.position.copy(frameCenter);
      adaptiveFrame.rotation.y = spec.rotationY;
      adaptiveFrame.castShadow = true;
      adaptiveFrame.receiveShadow = true;
      adaptiveFrame.visible = false;
      root.add(adaptiveFrame);
      this.items.set(spec.id, {
        spec,
        root,
        frame,
        original,
        plane,
        adaptiveFrame,
        frameDepth: frameSize.x,
        wall: game.room.getObjectByName(spec.wallNode),
        custom: false,
        image: null,
        record: null,
        texture: null,
        size: { width: spec.width, height: spec.height },
      });
    }
    $('#poster-close').addEventListener('click', () => this.close());
    $('#poster-cancel').addEventListener('click', () => this.close());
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
    $('#poster-choose').addEventListener('click', () => $('#poster-file').click());
    $('#poster-file').addEventListener('change', (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) this.choose(file);
    });
    $('#poster-apply').addEventListener('click', () => this.apply());
    $('#poster-reset').addEventListener('click', () => this.restore());
    for (const button of document.querySelectorAll('[data-poster-fit]'))
      button.addEventListener('click', () => {
        if (!this.draft?.image || this.busy) return;
        this.draft.fit = button.dataset.posterFit;
        this.draft.offset = [0, 0];
        this.draft.changed = true;
        this.render();
      });
    for (const button of document.querySelectorAll('[data-poster-layout]'))
      button.addEventListener('click', () => {
        if (!this.draft?.image || this.busy) return;
        this.draft.layout = button.dataset.posterLayout;
        this.draft.fit = this.draft.layout === 'auto' ? 'contain' : 'cover';
        this.draft.offset = [0, 0];
        this.draft.changed = true;
        this.render();
      });
    this.preview.addEventListener('pointerdown', (e) => {
      if (
        e.button !== 0 ||
        this.busy ||
        !this.draft?.image ||
        this.draft.layout === 'auto' ||
        this.draft.fit !== 'cover'
      )
        return;
      this.drag = { x: e.clientX, y: e.clientY, offset: [...this.draft.offset] };
      this.preview.setPointerCapture(e.pointerId);
    });
    this.preview.addEventListener('pointermove', (e) => {
      if (!this.drag || !this.draft) return;
      const rect = this.preview.getBoundingClientRect(),
        { width: w, height: h } = this.preview,
        image = this.draft.image,
        scale = Math.max(w / image.width, h / image.height),
        cropX = ((image.width * scale - w) * rect.width) / w,
        cropY = ((image.height * scale - h) * rect.height) / h;
      this.draft.offset = [
        cropX > 0.1 ? clamp(this.drag.offset[0] + (2 * (e.clientX - this.drag.x)) / cropX) : 0,
        cropY > 0.1 ? clamp(this.drag.offset[1] + (2 * (e.clientY - this.drag.y)) / cropY) : 0,
      ];
      this.draft.changed = true;
      this.render();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      this.preview.addEventListener(type, () => {
        this.drag = null;
      });
    this.preview.addEventListener('keydown', (e) => {
      if (
        this.busy ||
        !this.draft?.image ||
        this.draft.layout === 'auto' ||
        this.draft.fit !== 'cover' ||
        !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      const i = ['ArrowLeft', 'ArrowRight'].includes(e.key) ? 0 : 1;
      this.draft.offset[i] = clamp(
        this.draft.offset[i] + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -0.08 : 0.08),
      );
      this.draft.changed = true;
      this.render();
    });
  }
  async initialize() {
    try {
      this.db = await new Promise((resolve, reject) => {
        let settled = false;
        const request = indexedDB.open(DB_NAME, 1),
          timer = setTimeout(() => {
            settled = true;
            reject(new Error('本地存储暂不可用'));
          }, 5000);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
        request.onerror = () => {
          clearTimeout(timer);
          reject(request.error);
        };
        request.onblocked = () => {
          clearTimeout(timer);
          reject(new Error('本地存储被占用'));
        };
        request.onsuccess = () => {
          clearTimeout(timer);
          if (settled) request.result.close();
          else resolve(request.result);
        };
      });
      const records = await this.store('getAll');
      for (const record of records) {
        const item = this.items.get(record.id);
        if (!item || !(record.source instanceof Blob)) continue;
        try {
          const image = await createImageBitmap(record.source);
          this.install(item, record, image);
        } catch {
          this.warning = '有一张已保存的图片无法读取，可以重新选择。';
        }
      }
    } catch {
      this.warning = '浏览器暂不允许保存图片，本次更换仅在当前页面有效。';
      this.db?.close();
      this.db = null;
    }
    this.ready = true;
    this.update();
  }
  store(method, value) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE, method === 'getAll' ? 'readonly' : 'readwrite'),
        request = tx.objectStore(STORE)[method](value);
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error || request.error);
      tx.onabort = () => reject(tx.error || new Error('图片未能保存'));
    });
  }
  releaseDraft() {
    if (this.draft?.ownsImage) this.draft.image?.close();
    this.draft = null;
  }
  open(id) {
    const item = this.items.get(id);
    if (!item || !this.ready || this.opened) return;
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
    game.shell.dismissHint();
    this.selected = id;
    this.opened = true;
    this.busy = false;
    this.epoch++;
    this.draft = item.custom
      ? {
          image: item.image,
          source: item.record.source,
          fileName: item.record.fileName || '已保存的图片',
          layout: item.record.layout || 'fixed',
          fit: item.record.fit || 'cover',
          offset: [...(item.record.offset || [0, 0])],
          changed: false,
          ownsImage: false,
        }
      : { image: null, changed: false, layout: 'auto', fit: 'contain', offset: [0, 0] };
    $('#poster-title').textContent = item.spec.label;
    $('#poster-error').textContent = '';
    $('#poster-status').textContent = this.warning;
    this.render();
    this.dialog.showModal();
  }
  close() {
    if (!this.opened || this.saving) return;
    this.epoch++;
    this.opened = false;
    this.busy = false;
    this.releaseDraft();
    this.dialog.close();
    this.game.renderer.domElement.focus({ preventScroll: true });
  }
  async choose(file) {
    const token = ++this.epoch;
    this.busy = true;
    $('#poster-error').textContent = '';
    $('#poster-status').textContent = '正在准备图片…';
    this.render();
    let image = null,
      scaled = null;
    try {
      if (
        !/\.(jpe?g|png|webp)$/i.test(file.name) ||
        !['image/jpeg', 'image/png', 'image/webp', ''].includes(file.type)
      )
        throw new Error('请选择 JPG、PNG 或 WebP 图片。');
      if (file.size > 20 * 1024 * 1024) throw new Error('图片超过 20 MB，请先缩小后再选择。');
      image = await createImageBitmap(file);
      if (image.width * image.height > 50000000)
        throw new Error('图片尺寸过大，请先缩小后再选择。');
      const scale = Math.min(1, 2048 / Math.max(image.width, image.height)),
        canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fffaf5';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const source = await toBlob(canvas);
      scaled = await createImageBitmap(source);
      if (!this.opened || token !== this.epoch) return;
      this.releaseDraft();
      this.draft = {
        image: scaled,
        source,
        fileName: file.name.slice(0, 180),
        layout: 'auto',
        fit: 'contain',
        offset: [0, 0],
        changed: true,
        ownsImage: true,
      };
      scaled = null;
      $('#poster-status').textContent = '先看看效果，满意后点击「应用到海报」。';
    } catch (e) {
      if (this.opened && token === this.epoch) {
        $('#poster-error').textContent = e.message || '这张图片无法读取，请换一张。';
        $('#poster-status').textContent = '';
      }
    } finally {
      image?.close();
      scaled?.close();
      if (token === this.epoch) {
        this.busy = false;
        this.render();
      }
    }
  }
  paint(canvas, image, spec, fit, offset) {
    const aspect = spec.width / spec.height;
    canvas.width = Math.max(1, Math.round(1536 * Math.min(1, aspect)));
    canvas.height = Math.max(1, Math.round(1536 / Math.max(1, aspect)));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fffaf5';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const scale = (fit === 'contain' ? Math.min : Math.max)(
        canvas.width / image.width,
        canvas.height / image.height,
      ),
      w = image.width * scale,
      h = image.height * scale,
      x =
        (canvas.width - w) / 2 +
        (fit === 'cover' ? (offset[0] * Math.max(0, w - canvas.width)) / 2 : 0),
      y =
        (canvas.height - h) / 2 +
        (fit === 'cover' ? (offset[1] * Math.max(0, h - canvas.height)) / 2 : 0);
    ctx.drawImage(image, x, y, w, h);
  }
  render() {
    const item = this.items.get(this.selected),
      d = this.draft;
    if (!item) return;
    const has = !!d?.image;
    this.preview.hidden = !has;
    $('#poster-placeholder').hidden = has;
    $('#poster-file-name').textContent = has ? d.fileName : '原有装饰画';
    $('#poster-choose').disabled = this.busy;
    $('#poster-apply').disabled = this.busy || !has || !d.changed;
    $('#poster-apply').textContent = this.saving ? '正在保存…' : '应用到海报';
    $('#poster-reset').disabled = this.busy || !item.custom;
    for (const button of document.querySelectorAll('[data-poster-fit]')) {
      button.disabled = this.busy || !has;
      button.setAttribute('aria-pressed', String(d?.fit === button.dataset.posterFit));
    }
    for (const button of document.querySelectorAll('[data-poster-layout]')) {
      button.disabled = this.busy || !has;
      button.setAttribute('aria-pressed', String(d?.layout === button.dataset.posterLayout));
    }
    const auto = d?.layout === 'auto';
    $('#poster-fixed-options').hidden = auto;
    $('#poster-drag-hint').textContent = auto
      ? '画框按图片比例调整，完整显示图片。'
      : has && d.fit === 'cover'
        ? '拖动预览，可以调整裁剪位置。'
        : '保持图片比例，完整显示时空白处以奶油白衬底。';
    if (has) {
      this.paint(
        this.preview,
        d.image,
        posterSize(item.spec, d.image, d.layout),
        auto ? 'contain' : d.fit,
        auto ? [0, 0] : d.offset,
      );
      this.preview.style.cursor = !auto && d.fit === 'cover' ? 'grab' : 'default';
    }
  }
  install(item, record, image) {
    const auto = record.layout === 'auto',
      size = posterSize(item.spec, image, record.layout),
      canvas = document.createElement('canvas');
    this.paint(
      canvas,
      image,
      size,
      auto ? 'contain' : record.fit || 'cover',
      auto ? [0, 0] : record.offset || [0, 0],
    );
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(4, this.game.renderer.capabilities.getMaxAnisotropy());
    texture.name = 'Custom ' + item.spec.id;
    item.plane.scale.set(size.width / item.spec.width, size.height / item.spec.height, 1);
    item.adaptiveFrame.geometry.dispose();
    item.adaptiveFrame.geometry = new RoundedBoxGeometry(
      size.width + 0.12,
      size.height + 0.12,
      item.frameDepth,
      3,
      0.025,
    );
    item.size = size;
    item.texture?.dispose();
    if (item.image && item.image !== image) item.image.close();
    item.texture = texture;
    item.image = image;
    item.record = record;
    item.custom = true;
    item.plane.material.map = texture;
    item.plane.material.needsUpdate = true;
    this.update();
  }
  async apply() {
    if (this.busy || !this.draft?.image || !this.draft.changed) return;
    const item = this.items.get(this.selected),
      d = this.draft;
    this.busy = true;
    this.saving = true;
    $('#poster-error').textContent = '';
    this.render();
    try {
      const record = {
        id: item.spec.id,
        source: d.source,
        fileName: d.fileName,
        layout: d.layout,
        fit: d.fit,
        offset: [...d.offset],
        updatedAt: new Date().toISOString(),
      };
      if (this.db) await this.store('put', record);
      this.install(item, record, d.image);
      d.ownsImage = false;
      d.changed = false;
      this.saving = false;
      this.busy = false;
      this.game.toast(this.db ? '海报已更换并保存到当前浏览器' : '海报已更换，本次页面有效');
      this.close();
    } catch {
      $('#poster-error').textContent = '图片未能保存，原海报保持不变。请缩小图片后重试。';
    } finally {
      this.saving = false;
      this.busy = false;
      this.render();
    }
  }
  async restore() {
    const item = this.items.get(this.selected);
    if (!item?.custom || this.busy) return;
    this.busy = true;
    this.saving = true;
    this.render();
    try {
      if (this.db) await this.store('delete', item.spec.id);
      this.releaseDraft();
      item.texture?.dispose();
      item.image?.close();
      item.texture = null;
      item.image = null;
      item.record = null;
      item.custom = false;
      item.size = { width: item.spec.width, height: item.spec.height };
      item.plane.scale.set(1, 1, 1);
      item.plane.material.map = null;
      item.plane.material.needsUpdate = true;
      this.draft = { image: null, layout: 'auto', fit: 'contain', offset: [0, 0], changed: false };
      $('#poster-error').textContent = '';
      $('#poster-status').textContent = '已恢复原海报和画框。';
      this.update();
    } catch {
      $('#poster-error').textContent = '暂时无法恢复，请稍后重试。';
    } finally {
      this.busy = false;
      this.saving = false;
      this.render();
    }
  }
  frameFor(id) {
    const item = this.items.get(id);
    return item.custom && item.record?.layout === 'auto' ? item.adaptiveFrame : item.frame;
  }
  update() {
    for (const item of this.items.values()) {
      const visible = item.wall?.visible !== false,
        auto = item.custom && item.record?.layout === 'auto';
      item.frame.visible = visible && !auto;
      item.adaptiveFrame.visible = visible && auto;
      item.original.visible = visible && !item.custom;
      item.plane.visible = visible && item.custom;
    }
  }
  getState() {
    return {
      ready: this.ready,
      open: this.opened,
      selectedId: this.selected,
      busy: this.busy,
      storageAvailable: !!this.db,
      customPosterIds: [...this.items.values()].filter((i) => i.custom).map((i) => i.spec.id),
      items: [...this.items.values()].map((i) => ({
        id: i.spec.id,
        custom: i.custom,
        originalVisible: i.original.visible,
        imageVisible: i.plane.visible,
        frameVisible: i.frame.visible || i.adaptiveFrame.visible,
        originalFrameVisible: i.frame.visible,
        adaptiveFrameVisible: i.adaptiveFrame.visible,
        layout: i.record?.layout || 'fixed',
        width: i.size.width,
        height: i.size.height,
        imageAspect: i.image ? i.image.width / i.image.height : null,
        textureSize: i.texture ? [i.texture.image.width, i.texture.image.height] : null,
        fit: i.record?.fit || null,
      })),
      draft: this.draft
        ? {
            hasImage: !!this.draft.image,
            layout: this.draft.layout,
            fit: this.draft.fit,
            offset: this.draft.offset,
            changed: this.draft.changed,
          }
        : null,
      error: $('#poster-error').textContent,
    };
  }
  dispose() {
    this.epoch++;
    this.releaseDraft();
    this.db?.close();
    for (const item of this.items.values()) {
      item.texture?.dispose();
      item.image?.close();
      item.plane.geometry.dispose();
      item.plane.material.dispose();
      item.adaptiveFrame.geometry.dispose();
      item.adaptiveFrame.material.dispose();
      this.game.room.add(item.frame, item.original);
      item.root.removeFromParent();
    }
    if (this.opened) this.dialog.close();
  }
}
