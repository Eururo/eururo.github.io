import { assets } from '../../shared/asset-urls.js';
import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

export const EXPRESSIONS = {
  default: '默认',
  happy: '开心',
  wink: '眨眼',
  sleepy: '困倦',
  surprised: '惊讶',
};

export class CharacterExpressions {
  constructor(renderer, onChange = () => {}, { textureLoader = null } = {}) {
    this.current = 'default';
    this.requested = 'default';
    this.pending = false;
    this.targets = new Map();
    this.cache = new Map();
    this.loads = new Map();
    this.retained = new Set(['happy', 'wink', 'sleepy']);
    this.disposed = false;
    this.ticket = 0;
    this.onChange = onChange;
    this.transition = 1;
    this.ownsLoader = !textureLoader;
    this.loader = textureLoader || new KTX2Loader().setWorkerLimit(1).detectSupport(renderer);
    this.maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }
  register(root) {
    root.traverse((o) => {
      if (!o.isMesh || !/(^|_)Head($|_)/.test(o.name)) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m.map || this.targets.has(m)) continue;
        const previousCompile = m.onBeforeCompile,
          previousKey = m.customProgramCacheKey;
        const uniforms = { expressionPreviousMap: { value: m.map }, expressionBlend: { value: 1 } };
        m.onBeforeCompile = (shader) => {
          previousCompile.call(m, shader);
          Object.assign(shader.uniforms, uniforms);
          shader.fragmentShader =
            'uniform sampler2D expressionPreviousMap;uniform float expressionBlend;\n' +
            shader.fragmentShader;
          const chunk = THREE.ShaderChunk.map_fragment.replace(
            'diffuseColor *= sampledDiffuseColor;',
            'sampledDiffuseColor = mix(texture2D(expressionPreviousMap,vMapUv),sampledDiffuseColor,expressionBlend); diffuseColor *= sampledDiffuseColor;',
          );
          shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', chunk);
        };
        m.customProgramCacheKey = () => 'squirrel-expression-soft-blend-v2';
        m.needsUpdate = true;
        this.targets.set(m, { map: m.map, mesh: o.name, uniforms, previousCompile, previousKey });
        if (this.current !== 'default' && this.cache.has(this.current)) {
          m.map = this.cache.get(this.current);
          uniforms.expressionPreviousMap.value = m.map;
          m.needsUpdate = true;
        }
      }
    });
    this.onChange(this.getState());
  }
  async texture(id) {
    if (this.cache.has(id)) return this.cache.get(id);
    if (!this.loads.has(id))
      this.loads.set(
        id,
        this.loader
          .loadAsync(assets.textures.expressions[id])
          .then((texture) => {
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.flipY = false;
            texture.anisotropy = this.maxAnisotropy;
            if (this.disposed) {
              texture.dispose();
              throw new Error('表情组件已关闭');
            }
            this.cache.set(id, texture);
            return texture;
          })
          .finally(() => this.loads.delete(id)),
      );
    return this.loads.get(id);
  }
  preload(ids) {
    return Promise.all(
      ids
        .filter((id) => id !== 'default' && Object.hasOwn(EXPRESSIONS, id))
        .map((id) => this.texture(id)),
    );
  }
  async set(id) {
    if (!Object.hasOwn(EXPRESSIONS, id)) throw new Error('未知表情');
    const ticket = ++this.ticket;
    this.requested = id;
    this.pending = true;
    this.onChange(this.getState());
    try {
      let texture = null;
      if (id !== 'default') {
        texture = await this.texture(id);
      }
      if (ticket !== this.ticket) return false;
      this.finishTransition(id);
      for (const [material, original] of this.targets) {
        original.uniforms.expressionPreviousMap.value = material.map;
        original.uniforms.expressionBlend.value = 0;
        material.map = texture || original.map;
        material.needsUpdate = true;
      }
      this.transition = 0;
      this.current = id;
      return true;
    } finally {
      if (ticket === this.ticket) {
        this.pending = false;
        this.onChange(this.getState());
      }
    }
  }
  update(dt) {
    if (this.transition >= 1) return;
    this.transition = Math.min(1, this.transition + dt / 0.18);
    const t = this.transition * this.transition * (3 - 2 * this.transition);
    for (const v of this.targets.values()) v.uniforms.expressionBlend.value = t;
    if (this.transition === 1) this.finishTransition();
  }
  finishTransition(keep = null) {
    this.transition = 1;
    for (const [m, v] of this.targets) {
      v.uniforms.expressionBlend.value = 1;
      v.uniforms.expressionPreviousMap.value = m.map;
    }
    for (const [key, old] of this.cache)
      if (key !== this.current && key !== keep && !this.retained.has(key)) {
        old.dispose();
        this.cache.delete(key);
      }
  }
  getState() {
    return {
      current: this.current,
      label: EXPRESSIONS[this.current],
      requested: this.requested,
      pending: this.pending,
      targetCount: this.targets.size,
      meshes: [...this.targets.values()].map((v) => v.mesh),
      gpuVariantCount: this.cache.size,
      transition: this.transition,
    };
  }
  dispose() {
    this.disposed = true;
    this.ticket++;
    for (const [m, original] of this.targets) {
      m.map = original.map;
      m.onBeforeCompile = original.previousCompile;
      m.customProgramCacheKey = original.previousKey;
      m.needsUpdate = true;
    }
    for (const t of this.cache.values()) t.dispose();
    this.cache.clear();
    if (this.ownsLoader) this.loader.dispose();
  }
}
